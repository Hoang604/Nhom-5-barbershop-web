import type { Pool, PoolConnection } from "mysql2/promise";
import {
  DAYS_OF_WEEK,
  type DayOfWeek,
  type ShopConfig,
} from "@barbershop/shared";

export type DbExecutor = Pool | PoolConnection;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function isDayOfWeek(value: string): value is DayOfWeek {
  return DAYS_OF_WEEK.some((day) => day === value);
}

function parseShopConfigRow(row: unknown): ShopConfig {
  if (!isRecord(row)) {
    throw new Error("Invalid shop_config row");
  }
  const openTime = row["open_time"];
  const closeTime = row["close_time"];
  const rawWorkDays = row["work_days"];
  const minAdvance = Number(row["min_advance_booking_minutes"]);
  const maxDays = Number(row["max_advance_booking_days"]);

  if (
    typeof openTime !== "string" ||
    typeof closeTime !== "string" ||
    typeof rawWorkDays !== "string" ||
    !Number.isInteger(minAdvance) ||
    minAdvance < 0 ||
    !Number.isInteger(maxDays) ||
    maxDays <= 0
  ) {
    throw new Error("Malformed shop_config record in database");
  }

  const workDays = rawWorkDays.split(",").map((item) => item.trim());
  if (
    workDays.length === 0 ||
    !workDays.every((day) => day.length > 0 && isDayOfWeek(day))
  ) {
    throw new Error("Malformed shop_config.work_days value in database");
  }

  return {
    openTime,
    closeTime,
    workDays: workDays as DayOfWeek[],
    minAdvanceBookingMinutes: minAdvance,
    maxAdvanceBookingDays: maxDays,
  };
}

export async function findShopConfig(
  executor: DbExecutor,
): Promise<ShopConfig | null> {
  const [rows] = await executor.execute(
    `SELECT
       TIME_FORMAT(open_time, '%H:%i') AS open_time,
       TIME_FORMAT(close_time, '%H:%i') AS close_time,
       work_days,
       min_advance_booking_minutes,
       max_advance_booking_days
     FROM shop_config
     WHERE id = 1
     LIMIT 1`,
  );
  if (!Array.isArray(rows) || rows.length === 0) {
    return null;
  }
  const first = rows[0];
  return first === undefined ? null : parseShopConfigRow(first);
}
