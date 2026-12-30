import type { PoolConnection } from "mysql2/promise";
import {
  ERROR_CODES,
  SHOP_TIMEZONE_OFFSET,
  getDayOfWeek,
} from "@barbershop/shared";
import { AppError } from "../../errors/app-error.js";
import type {
  BarberAvailabilityPolicy,
  EffectiveWorkingWindowsResult,
  TimeInterval,
} from "../contracts.js";
import { findShopConfig } from "../shop/shop.repository.js";

const SHOP_OFFSET_MS = 7 * 60 * 60 * 1000;
const SHOP_TIME_PATTERN = /^([01]\d|2[0-3]):([0-5]\d)(?::([0-5]\d))?$/;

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

function parseShopDateTimeToMs(date: string, time: string): number {
  const match = SHOP_TIME_PATTERN.exec(time);
  if (match === null) {
    throw new RangeError(`Invalid shop time: "${time}"`);
  }
  const hour = match[1];
  const minute = match[2];
  if (hour === undefined || minute === undefined) {
    throw new RangeError(`Invalid shop time: "${time}"`);
  }
  const second = match[3] ?? "00";
  const ms = Date.parse(
    `${date}T${hour}:${minute}:${second}${SHOP_TIMEZONE_OFFSET}`,
  );
  if (Number.isNaN(ms)) {
    throw new RangeError(`Invalid shop datetime: "${date} ${time}"`);
  }
  return ms;
}

function toShopDateString(timestampMs: number): string {
  const shifted = new Date(timestampMs + SHOP_OFFSET_MS);
  const year = shifted.getUTCFullYear();
  const month = String(shifted.getUTCMonth() + 1).padStart(2, "0");
  const day = String(shifted.getUTCDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

type WeeklyScheduleRow = {
  isWorking: boolean;
  startTime: string | null;
  endTime: string | null;
};

function parseWeeklyScheduleRow(row: unknown): WeeklyScheduleRow {
  if (!isRecord(row)) {
    throw new Error("Invalid barber_weekly_schedules row");
  }
  const isWorking = parseBooleanFlag(
    row["is_working"],
    "barber_weekly_schedules.is_working",
  );
  const startTime = row["start_time"];
  const endTime = row["end_time"];
  if (
    (startTime !== null && typeof startTime !== "string") ||
    (endTime !== null && typeof endTime !== "string")
  ) {
    throw new Error("Malformed barber_weekly_schedules record in database");
  }
  return { isWorking, startTime, endTime };
}

async function getEffectiveWorkingWindows(
  conn: PoolConnection,
  barberId: number,
  date: string,
): Promise<EffectiveWorkingWindowsResult> {
  const shopConfig = await findShopConfig(conn);
  if (shopConfig === null) {
    throw new AppError(
      500,
      ERROR_CODES.INTERNAL_ERROR,
      "Shop configuration is missing",
    );
  }

  const dayOfWeek = getDayOfWeek(date);
  if (!shopConfig.workDays.includes(dayOfWeek)) {
    return { isShopOpen: false, shopConfig, windows: [] };
  }

  const [rows] = await conn.execute(
    `SELECT
       is_working,
       TIME_FORMAT(start_time, '%H:%i') AS start_time,
       TIME_FORMAT(end_time, '%H:%i') AS end_time
     FROM barber_weekly_schedules
     WHERE barber_id = ? AND day_of_week = ?
     LIMIT 1`,
    [barberId, dayOfWeek],
  );
  if (!Array.isArray(rows) || rows.length === 0) {
    return { isShopOpen: true, shopConfig, windows: [] };
  }

  const first = rows[0];
  if (first === undefined) {
    return { isShopOpen: true, shopConfig, windows: [] };
  }
  const schedule = parseWeeklyScheduleRow(first);
  if (
    !schedule.isWorking ||
    schedule.startTime === null ||
    schedule.endTime === null
  ) {
    return { isShopOpen: true, shopConfig, windows: [] };
  }

  const shopOpenMs = parseShopDateTimeToMs(date, shopConfig.openTime);
  const shopCloseMs = parseShopDateTimeToMs(date, shopConfig.closeTime);
  const scheduleStartMs = parseShopDateTimeToMs(date, schedule.startTime);
  const scheduleEndMs = parseShopDateTimeToMs(date, schedule.endTime);

  const startMs = Math.max(shopOpenMs, scheduleStartMs);
  const endMs = Math.min(shopCloseMs, scheduleEndMs);
  if (startMs >= endMs) {
    return { isShopOpen: true, shopConfig, windows: [] };
  }

  const windows: TimeInterval[] = [
    { start: new Date(startMs), end: new Date(endMs) },
  ];
  windows.sort((a, b) => a.start.getTime() - b.start.getTime());
  return { isShopOpen: true, shopConfig, windows };
}

export const barberAvailabilityPolicy: BarberAvailabilityPolicy = {
  getEffectiveWorkingWindows,

  async assertIntervalWithinWorkingHours(
    conn: PoolConnection,
    barberId: number,
    startTime: Date,
    endTime: Date,
  ): Promise<void> {
    const startMs = startTime.getTime();
    const endMs = endTime.getTime();
    if (endMs <= startMs) {
      throw new AppError(
        422,
        ERROR_CODES.SLOT_UNAVAILABLE,
        "Invalid booking time interval",
      );
    }

    const startDate = toShopDateString(startMs);
    const endDate = toShopDateString(endMs - 1);
    if (startDate !== endDate) {
      throw new AppError(
        422,
        ERROR_CODES.SLOT_UNAVAILABLE,
        "Booking interval cannot span multiple days",
      );
    }

    const working = await getEffectiveWorkingWindows(conn, barberId, startDate);
    if (!working.isShopOpen) {
      throw new AppError(
        422,
        ERROR_CODES.SLOT_UNAVAILABLE,
        "Shop is closed on the selected date",
      );
    }

    const fitsInsideWindow = working.windows.some(
      (window) =>
        startMs >= window.start.getTime() && endMs <= window.end.getTime(),
    );
    if (!fitsInsideWindow) {
      throw new AppError(
        422,
        ERROR_CODES.SLOT_UNAVAILABLE,
        "Selected time interval is outside the barber's working hours",
      );
    }
  },
};
