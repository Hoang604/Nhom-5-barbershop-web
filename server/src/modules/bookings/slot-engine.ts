import {
  SHOP_TIMEZONE_OFFSET,
  SLOT_STEP_MINUTES,
  intervalsOverlap,
  isAlignedToSlotStep,
  minutesToTime,
  timeToMinutes,
  type AvailabilitySlot,
  type SlotUnavailableReason,
} from "@barbershop/shared";

const SHOP_OFFSET_MS = 7 * 60 * 60 * 1000;
const SHOP_TIME_PATTERN = /^([01]\d|2[0-3]):([0-5]\d)(?::([0-5]\d))?$/;
const MS_PER_MINUTE = 60_000;
const MS_PER_DAY = 86_400_000;
const DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;

export type TimeRangeMs = {
  startMs: number;
  endMs: number;
};

export type ShopDayRange = {
  startMs: number;
  endExclusiveMs: number;
  startSql: string;
  endExclusiveSql: string;
};

export type GenerateDailySlotsInput = {
  date: string;
  openTime: string;
  closeTime: string;
  durationMinutes: number;
  isShopOpen: boolean;
  workingWindows: readonly TimeRangeMs[];
  existingBookings: readonly TimeRangeMs[];
  nowMs: number;
  minAdvanceBookingMinutes: number;
  maxAdvanceBookingDays: number;
};

function pad2(value: number): string {
  return String(value).padStart(2, "0");
}

function parseDateParts(date: string): { year: number; month: number; day: number } {
  const match = DATE_PATTERN.exec(date);
  if (match === null) {
    throw new RangeError(`Invalid YYYY-MM-DD date string: "${date}"`);
  }
  const yearStr = match[1];
  const monthStr = match[2];
  const dayStr = match[3];
  if (yearStr === undefined || monthStr === undefined || dayStr === undefined) {
    throw new RangeError(`Invalid YYYY-MM-DD date string: "${date}"`);
  }
  const year = Number(yearStr);
  const month = Number(monthStr);
  const day = Number(dayStr);
  const utc = new Date(Date.UTC(year, month - 1, day));
  if (
    utc.getUTCFullYear() !== year ||
    utc.getUTCMonth() !== month - 1 ||
    utc.getUTCDate() !== day
  ) {
    throw new RangeError(`Invalid calendar date: "${date}"`);
  }
  return { year, month, day };
}

export function addCalendarDays(date: string, days: number): string {
  const { year, month, day } = parseDateParts(date);
  const utc = new Date(Date.UTC(year, month - 1, day + days));
  return `${utc.getUTCFullYear()}-${pad2(utc.getUTCMonth() + 1)}-${pad2(utc.getUTCDate())}`;
}

export function parseShopDateTimeToMs(date: string, time: string): number {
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

export function parseMysqlDateTimeToMs(value: string): number {
  const iso = `${value.replace(" ", "T")}${SHOP_TIMEZONE_OFFSET}`;
  const ms = Date.parse(iso);
  if (Number.isNaN(ms)) {
    throw new RangeError(`Invalid MySQL DATETIME string: "${value}"`);
  }
  return ms;
}

export function toShopDateString(timestampMs: number): string {
  const shifted = new Date(timestampMs + SHOP_OFFSET_MS);
  return `${shifted.getUTCFullYear()}-${pad2(shifted.getUTCMonth() + 1)}-${pad2(shifted.getUTCDate())}`;
}

export function toShopIsoString(timestampMs: number): string {
  const shifted = new Date(timestampMs + SHOP_OFFSET_MS);
  const datePart = `${shifted.getUTCFullYear()}-${pad2(shifted.getUTCMonth() + 1)}-${pad2(shifted.getUTCDate())}`;
  const timePart = `${pad2(shifted.getUTCHours())}:${pad2(shifted.getUTCMinutes())}:${pad2(shifted.getUTCSeconds())}`;
  return `${datePart}T${timePart}${SHOP_TIMEZONE_OFFSET}`;
}

export function toShopMysqlDateTime(timestampMs: number): string {
  const shifted = new Date(timestampMs + SHOP_OFFSET_MS);
  const datePart = `${shifted.getUTCFullYear()}-${pad2(shifted.getUTCMonth() + 1)}-${pad2(shifted.getUTCDate())}`;
  const timePart = `${pad2(shifted.getUTCHours())}:${pad2(shifted.getUTCMinutes())}:${pad2(shifted.getUTCSeconds())}`;
  return `${datePart} ${timePart}`;
}

export function getShopDayRange(date: string): ShopDayRange {
  const startMs = parseShopDateTimeToMs(date, "00:00:00");
  return {
    startMs,
    endExclusiveMs: startMs + MS_PER_DAY,
    startSql: `${date} 00:00:00`,
    endExclusiveSql: `${addCalendarDays(date, 1)} 00:00:00`,
  };
}

export function isTimestampAlignedToSlotGrid(timestampMs: number): boolean {
  const shifted = new Date(timestampMs + SHOP_OFFSET_MS);
  return (
    shifted.getUTCSeconds() === 0 &&
    shifted.getUTCMilliseconds() === 0 &&
    isAlignedToSlotStep(shifted.getUTCMinutes())
  );
}

export function checkAdvanceBookingWindow(params: {
  startTimeMs: number;
  date: string;
  nowMs: number;
  minAdvanceBookingMinutes: number;
  maxAdvanceBookingDays: number;
}): "OK" | "TOO_SOON" | "OUT_OF_RANGE" {
  const maxDate = addCalendarDays(
    toShopDateString(params.nowMs),
    params.maxAdvanceBookingDays,
  );
  if (params.date > maxDate) {
    return "OUT_OF_RANGE";
  }
  const minAllowedStartMs =
    params.nowMs + params.minAdvanceBookingMinutes * MS_PER_MINUTE;
  if (params.startTimeMs < minAllowedStartMs) {
    return "TOO_SOON";
  }
  return "OK";
}

export function isIntervalContainedInAnyWindow(
  startMs: number,
  endMs: number,
  windows: readonly TimeRangeMs[],
): boolean {
  return windows.some(
    (window) => startMs >= window.startMs && endMs <= window.endMs,
  );
}

export function generateDailySlots(
  input: GenerateDailySlotsInput,
): AvailabilitySlot[] {
  const openMinutes = timeToMinutes(input.openTime.slice(0, 5));
  const closeMinutes = timeToMinutes(input.closeTime.slice(0, 5));
  const slots: AvailabilitySlot[] = [];

  for (
    let startMinute = openMinutes;
    startMinute + input.durationMinutes <= closeMinutes;
    startMinute += SLOT_STEP_MINUTES
  ) {
    const slotStartMs = parseShopDateTimeToMs(
      input.date,
      minutesToTime(startMinute),
    );
    const slotEndMs = slotStartMs + input.durationMinutes * MS_PER_MINUTE;

    let reason: SlotUnavailableReason | null = null;

    if (!input.isShopOpen) {
      reason = "SHOP_CLOSED";
    } else {
      const advanceCheck = checkAdvanceBookingWindow({
        startTimeMs: slotStartMs,
        date: input.date,
        nowMs: input.nowMs,
        minAdvanceBookingMinutes: input.minAdvanceBookingMinutes,
        maxAdvanceBookingDays: input.maxAdvanceBookingDays,
      });

      if (advanceCheck !== "OK") {
        reason = advanceCheck;
      } else if (
        !isIntervalContainedInAnyWindow(
          slotStartMs,
          slotEndMs,
          input.workingWindows,
        )
      ) {
        reason = "OUTSIDE_SCHEDULE";
      } else if (
        input.existingBookings.some((booking) =>
          intervalsOverlap(
            slotStartMs,
            slotEndMs,
            booking.startMs,
            booking.endMs,
          ),
        )
      ) {
        reason = "BOOKED";
      }
    }

    slots.push({
      startTime: toShopIsoString(slotStartMs),
      endTime: toShopIsoString(slotEndMs),
      status: reason === null ? "AVAILABLE" : "UNAVAILABLE",
      reason,
    });
  }

  return slots;
}