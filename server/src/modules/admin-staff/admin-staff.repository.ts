import type { AdminBarber } from "@barbershop/shared";
import type { DbExecutor } from "../shop/shop.repository.js";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function parseBooleanFlag(value: unknown, fieldName: string): boolean {
  if (value === 1 || value === true) {
    return true;
  }
  if (value === 0 || value === false) {
    return false;
  }
  throw new Error(`Invalid boolean flag for ${fieldName}`);
}

function parsePositiveInt(value: unknown, fieldName: string): number {
  const num = Number(value);
  if (!Number.isInteger(num) || num <= 0) {
    throw new Error(`Invalid positive integer for ${fieldName}`);
  }
  return num;
}

function extractInsertId(result: unknown): number {
  if (!isRecord(result) || typeof result["insertId"] !== "number") {
    throw new Error("MySQL insert did not return a numeric insertId");
  }
  return result["insertId"];
}

function parseAdminBarberRow(row: unknown): AdminBarber {
  if (!isRecord(row)) {
    throw new Error("Invalid barber row returned from MySQL");
  }
  const name = row["name"];
  const phoneNumber = row["phone_number"];
  if (typeof name !== "string" || typeof phoneNumber !== "string") {
    throw new Error("Malformed barber record in database");
  }
  return {
    id: parsePositiveInt(row["id"], "users.id"),
    name,
    phoneNumber,
    isActive: parseBooleanFlag(row["is_active"], "users.is_active"),
  };
}

export function isDuplicateEntryError(error: unknown): boolean {
  if (!isRecord(error)) {
    return false;
  }
  return error["code"] === "ER_DUP_ENTRY" || error["errno"] === 1062;
}

const BARBER_SELECT_SQL = `
  SELECT id, name, phone_number, is_active
  FROM users
`;

export async function listBarbers(
  executor: DbExecutor,
): Promise<AdminBarber[]> {
  const [rows] = await executor.execute(
    `${BARBER_SELECT_SQL}
     WHERE role = 'BARBER'
     ORDER BY id ASC`,
  );
  if (!Array.isArray(rows)) {
    throw new Error("Unexpected query result when listing barbers");
  }
  return rows.map(parseAdminBarberRow);
}

export async function findBarberById(
  executor: DbExecutor,
  barberId: number,
): Promise<AdminBarber | null> {
  const [rows] = await executor.execute(
    `${BARBER_SELECT_SQL}
     WHERE id = ? AND role = 'BARBER'
     LIMIT 1`,
    [barberId],
  );
  if (!Array.isArray(rows) || rows.length === 0) {
    return null;
  }
  const first = rows[0];
  return first === undefined ? null : parseAdminBarberRow(first);
}

export async function insertBarber(
  executor: DbExecutor,
  input: { name: string; phoneNumber: string; passwordHash: string },
): Promise<number> {
  const [result] = await executor.execute(
    `INSERT INTO users (name, phone_number, password_hash, role, is_active)
     VALUES (?, ?, ?, 'BARBER', TRUE)`,
    [input.name, input.phoneNumber, input.passwordHash],
  );
  return extractInsertId(result);
}

export async function updateBarber(
  executor: DbExecutor,
  barberId: number,
  patch: { name?: string; isActive?: boolean },
): Promise<void> {
  const clauses: string[] = [];
  const params: Array<string | number | boolean> = [];

  if (patch.name !== undefined) {
    clauses.push("name = ?");
    params.push(patch.name);
  }
  if (patch.isActive !== undefined) {
    clauses.push("is_active = ?");
    params.push(patch.isActive);
  }

  if (clauses.length === 0) {
    throw new Error("updateBarber called without any fields to update");
  }

  params.push(barberId);
  await executor.execute(
    `UPDATE users SET ${clauses.join(", ")} WHERE id = ? AND role = 'BARBER'`,
    params,
  );
}
