import type { PoolConnection } from "mysql2/promise";
import {
  DAYS_OF_WEEK,
  ERROR_CODES,
  getDayOfWeek,
  type DayOfWeek,
  type ShopConfig,
} from "@barbershop/shared";
import { AppError } from "../../errors/app-error.js";
import type {
  BarberAvailabilityPolicy,
  EffectiveWorkingWindowsResult,
} from "../contracts.js";
import { parseShopDateTimeToMs, toShopDateString } from "./slot-engine.js";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function isDayOfWeek(value: string): value is DayOfWeek {
  return DAYS_OF_WEEK.some((day) => day === value);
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

  const workDays = rawWorkDays
    .split(",")
    .map((item) => item.trim())
    .filter(isDayOfWeek);

  if (workDays.length === 0) {
    throw new Error("shop_config.work_days is empty");
  }

  return {
    openTime,
    closeTime,
    workDays,
    minAdvanceBookingMinutes: minAdvance,
    maxAdvanceBookingDays: maxDays,
  };
}

export const tempBarberAvailabilityPolicy: BarberAvailabilityPolicy = {
  async getEffectiveWorkingWindows(
    conn: PoolConnection,
    barberId: number,
    date: string,
  ): Promise<EffectiveWorkingWindowsResult> {
    const [configRows] = await conn.execute(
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
    if (!Array.isArray(configRows) || configRows.length === 0) {
      throw new AppError(
        500,
        ERROR_CODES.INTERNAL_ERROR,
        "Shop configuration is missing",
      );
    }
    const firstConfig = configRows[0];
    if (firstConfig === undefined) {
      throw new AppError(
        500,
        ERROR_CODES.INTERNAL_ERROR,
        "Shop configuration is missing",
      );
    }
    const shopConfig = parseShopConfigRow(firstConfig);

    const dayOfWeek = getDayOfWeek(date);
    if (!shopConfig.workDays.includes(dayOfWeek)) {
      return {
        isShopOpen: false,
        shopConfig,
        windows: [],
      };
    }

    const [scheduleRows] = await conn.execute(
      `SELECT
         is_working,
         TIME_FORMAT(start_time, '%H:%i') AS start_time,
         TIME_FORMAT(end_time, '%H:%i') AS end_time
       FROM barber_weekly_schedules
       WHERE barber_id = ? AND day_of_week = ?
       LIMIT 1`,
      [barberId, dayOfWeek],
    );
    if (!Array.isArray(scheduleRows) || scheduleRows.length === 0) {
      return {
        isShopOpen: true,
        shopConfig,
        windows: [],
      };
    }

    const scheduleRow = scheduleRows[0];
    if (!isRecord(scheduleRow)) {
      throw new Error("Invalid barber_weekly_schedules row");
    }
    const isWorking = parseBooleanFlag(
      scheduleRow["is_working"],
      "barber_weekly_schedules.is_working",
    );
    const schedStart = scheduleRow["start_time"];
    const schedEnd = scheduleRow["end_time"];

    if (!isWorking || typeof schedStart !== "string" || typeof schedEnd !== "string") {
      return {
        isShopOpen: true,
        shopConfig,
        windows: [],
      };
    }

    const shopOpenMs = parseShopDateTimeToMs(date, shopConfig.openTime);
    const shopCloseMs = parseShopDateTimeToMs(date, shopConfig.closeTime);
    const schedStartMs = parseShopDateTimeToMs(date, schedStart);
    const schedEndMs = parseShopDateTimeToMs(date, schedEnd);

    const startMs = Math.max(shopOpenMs, schedStartMs);
    const endMs = Math.min(shopCloseMs, schedEndMs);
    if (startMs >= endMs) {
      return {
        isShopOpen: true,
        shopConfig,
        windows: [],
      };
    }

    return {
      isShopOpen: true,
      shopConfig,
      windows: [
        {
          start: new Date(startMs),
          end: new Date(endMs),
        },
      ],
    };
  },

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

    const working = await this.getEffectiveWorkingWindows(
      conn,
      barberId,
      startDate,
    );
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