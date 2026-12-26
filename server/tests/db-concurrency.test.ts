import assert from "node:assert/strict";
import { after, beforeEach, describe, it } from "node:test";
import {
  closePool,
  lockBarberForUpdate,
  pool,
  withTransaction,
} from "../src/db/pool.js";
import { seedDatabase } from "../src/db/seed.js";
import { resetDatabase } from "./helpers/test-env.js";

function extractCount(rows: unknown): number {
  if (!Array.isArray(rows) || rows.length === 0) {
    throw new Error("Expected COUNT(*) row");
  }
  const first = rows[0];
  if (typeof first !== "object" || first === null || !("total" in first)) {
    throw new Error("Missing total column in COUNT(*) row");
  }
  return Number(first.total);
}

function extractRowId(row: unknown): number {
  if (typeof row !== "object" || row === null || !("id" in row)) {
    throw new Error("Missing id column in row");
  }
  return Number(row.id);
}

describe("Database pool, seed idempotency, and barber lock", () => {
  beforeEach(async () => {
    await resetDatabase();
  });

  after(async () => {
    await closePool();
  });

  it("rolls back all writes atomically when a transaction callback throws", async () => {
    await assert.rejects(
      withTransaction(async (conn) => {
        await conn.execute(
          `INSERT INTO services (name, description, price, duration_minutes)
           VALUES ('Rollback Test Service', 'Temp', 100000, 30)`,
        );
        throw new Error("Simulated failure after insert");
      }),
      /Simulated failure after insert/,
    );

    const [rows] = await pool.query(
      "SELECT COUNT(*) AS total FROM services WHERE name = 'Rollback Test Service'",
    );
    assert.equal(extractCount(rows), 0);
  });

  it("seeds default shop_config, users, weekly schedules, and services idempotently", async () => {
    await seedDatabase();
    await seedDatabase();

    const [configRows] = await pool.query(
      "SELECT COUNT(*) AS total FROM shop_config",
    );
    const [adminRows] = await pool.query(
      "SELECT COUNT(*) AS total FROM users WHERE role = 'ADMIN'",
    );
    const [barberRows] = await pool.query(
      "SELECT COUNT(*) AS total FROM users WHERE role = 'BARBER'",
    );
    const [scheduleRows] = await pool.query(
      "SELECT COUNT(*) AS total FROM barber_weekly_schedules",
    );
    const [serviceRows] = await pool.query(
      "SELECT COUNT(*) AS total FROM services",
    );

    assert.equal(extractCount(configRows), 1);
    assert.equal(extractCount(adminRows), 1);
    assert.equal(extractCount(barberRows), 2);
    assert.equal(extractCount(scheduleRows), 14);
    assert.equal(extractCount(serviceRows), 3);
  });

  it("locks one barber row for update and returns its active state", async () => {
    await seedDatabase();
    const [rows] = await pool.query(
      "SELECT id FROM users WHERE role = 'BARBER' ORDER BY id ASC LIMIT 1",
    );
    assert.ok(Array.isArray(rows) && rows.length === 1);
    const barberId = extractRowId(rows[0]);

    const locked = await withTransaction(async (conn) =>
      lockBarberForUpdate(conn, barberId),
    );
    assert.deepEqual(locked, { id: barberId, isActive: true });

    const missing = await withTransaction(async (conn) =>
      lockBarberForUpdate(conn, 999999),
    );
    assert.equal(missing, null);
  });
});
