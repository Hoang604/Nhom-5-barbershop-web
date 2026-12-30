import {
  type PublicBarber,
  type Service,
} from "@barbershop/shared";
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

function parseNonNegativeInt(value: unknown, fieldName: string): number {
  const num = Number(value);
  if (!Number.isInteger(num) || num < 0) {
    throw new Error(`Invalid non-negative integer for ${fieldName}`);
  }
  return num;
}

function extractInsertId(result: unknown): number {
  if (!isRecord(result) || typeof result["insertId"] !== "number") {
    throw new Error("MySQL insert did not return a numeric insertId");
  }
  return result["insertId"];
}

function parseServiceRow(row: unknown): Service {
  if (!isRecord(row)) {
    throw new Error("Invalid service row returned from MySQL");
  }
  const name = row["name"];
  const description = row["description"];
  if (
    typeof name !== "string" ||
    (description !== null && typeof description !== "string")
  ) {
    throw new Error("Malformed service record in database");
  }
  return {
    id: parsePositiveInt(row["id"], "services.id"),
    name,
    description,
    price: parseNonNegativeInt(row["price"], "services.price"),
    durationMinutes: parsePositiveInt(
      row["duration_minutes"],
      "services.duration_minutes",
    ),
    isActive: parseBooleanFlag(row["is_active"], "services.is_active"),
  };
}

function parsePublicBarberRow(row: unknown): PublicBarber {
  if (!isRecord(row)) {
    throw new Error("Invalid barber row returned from MySQL");
  }
  const name = row["name"];
  if (typeof name !== "string") {
    throw new Error("Malformed barber name in database");
  }
  return {
    id: parsePositiveInt(row["id"], "users.id"),
    name,
  };
}

const SERVICE_SELECT_SQL = `
  SELECT id, name, description, price, duration_minutes, is_active
  FROM services
`;

export async function listServices(
  executor: DbExecutor,
  activeOnly: boolean,
): Promise<Service[]> {
  const [rows] = await executor.execute(
    `${SERVICE_SELECT_SQL}
     ${activeOnly ? "WHERE is_active = TRUE" : ""}
     ORDER BY id ASC`,
  );
  if (!Array.isArray(rows)) {
    throw new Error("Unexpected query result when listing services");
  }
  return rows.map(parseServiceRow);
}

export async function findServiceById(
  executor: DbExecutor,
  serviceId: number,
): Promise<Service | null> {
  const [rows] = await executor.execute(
    `${SERVICE_SELECT_SQL}
     WHERE id = ?
     LIMIT 1`,
    [serviceId],
  );
  if (!Array.isArray(rows) || rows.length === 0) {
    return null;
  }
  const first = rows[0];
  return first === undefined ? null : parseServiceRow(first);
}

export async function insertService(
  executor: DbExecutor,
  input: {
    name: string;
    description: string | null;
    price: number;
    durationMinutes: number;
    isActive: boolean;
  },
): Promise<number> {
  const [result] = await executor.execute(
    `INSERT INTO services (name, description, price, duration_minutes, is_active)
     VALUES (?, ?, ?, ?, ?)`,
    [
      input.name,
      input.description,
      input.price,
      input.durationMinutes,
      input.isActive,
    ],
  );
  return extractInsertId(result);
}

export async function updateService(
  executor: DbExecutor,
  serviceId: number,
  patch: {
    name?: string;
    description?: string | null;
    price?: number;
    durationMinutes?: number;
    isActive?: boolean;
  },
): Promise<void> {
  const clauses: string[] = [];
  const params: Array<string | number | boolean | null> = [];

  if (patch.name !== undefined) {
    clauses.push("name = ?");
    params.push(patch.name);
  }
  if (patch.description !== undefined) {
    clauses.push("description = ?");
    params.push(patch.description);
  }
  if (patch.price !== undefined) {
    clauses.push("price = ?");
    params.push(patch.price);
  }
  if (patch.durationMinutes !== undefined) {
    clauses.push("duration_minutes = ?");
    params.push(patch.durationMinutes);
  }
  if (patch.isActive !== undefined) {
    clauses.push("is_active = ?");
    params.push(patch.isActive);
  }

  if (clauses.length === 0) {
    throw new Error("updateService called without any fields to update");
  }

  params.push(serviceId);
  await executor.execute(
    `UPDATE services SET ${clauses.join(", ")} WHERE id = ?`,
    params,
  );
}

export async function listPublicBarbers(
  executor: DbExecutor,
): Promise<PublicBarber[]> {
  const [rows] = await executor.execute(
    `SELECT id, name
     FROM users
     WHERE role = 'BARBER' AND is_active = TRUE
     ORDER BY id ASC`,
  );
  if (!Array.isArray(rows)) {
    throw new Error("Unexpected query result when listing barbers");
  }
  return rows.map(parsePublicBarberRow);
}
