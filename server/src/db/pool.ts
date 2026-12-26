import mysql, { type Pool, type PoolConnection } from "mysql2/promise";
import { SHOP_TIMEZONE_OFFSET } from "@barbershop/shared";
import { config } from "../config.js";

export type LockedBarber = {
  id: number;
  isActive: boolean;
};

export const pool: Pool = mysql.createPool({
  host: config.mysql.host,
  port: config.mysql.port,
  user: config.mysql.user,
  password: config.mysql.password,
  database: config.mysql.database,
  timezone: SHOP_TIMEZONE_OFFSET,
  // Local Docker MySQL 8.4 uses a self-signed TLS cert; encrypt transport for caching_sha2_password
  ssl: { rejectUnauthorized: false },
  waitForConnections: true,
  connectionLimit: 10,
  queueLimit: 0,
});

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

export async function withTransaction<T>(
  fn: (conn: PoolConnection) => Promise<T>,
): Promise<T> {
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const result = await fn(conn);
    await conn.commit();
    return result;
  } catch (error: unknown) {
    try {
      await conn.rollback();
    } catch (rollbackError: unknown) {
      console.error("Failed to rollback transaction:", rollbackError);
    }
    throw error;
  } finally {
    conn.release();
  }
}

function parseLockedBarberRow(row: unknown): LockedBarber {
  if (!isRecord(row)) {
    throw new Error("Invalid barber lock row returned from MySQL");
  }
  const id = Number(row["id"]);
  const rawActive = row["is_active"];
  const isActive = rawActive === 1 || rawActive === true;
  if (!Number.isInteger(id) || id <= 0) {
    throw new Error("Invalid barber id returned from lock query");
  }
  if (rawActive !== 0 && rawActive !== 1 && typeof rawActive !== "boolean") {
    throw new Error("Invalid is_active flag returned from lock query");
  }
  return { id, isActive };
}

export async function lockBarberForUpdate(
  conn: PoolConnection,
  barberId: number,
): Promise<LockedBarber | null> {
  if (!Number.isInteger(barberId) || barberId <= 0) {
    throw new RangeError(`Invalid barberId for row lock: ${barberId}`);
  }

  const [rows] = await conn.execute(
    "SELECT id, is_active FROM users WHERE id = ? AND role = 'BARBER' LIMIT 1 FOR UPDATE",
    [barberId],
  );
  if (!Array.isArray(rows)) {
    throw new Error("Unexpected query result when locking barber row");
  }
  if (rows.length === 0) {
    return null;
  }
  return parseLockedBarberRow(rows[0]);
}

export async function closePool(): Promise<void> {
  await pool.end();
}
