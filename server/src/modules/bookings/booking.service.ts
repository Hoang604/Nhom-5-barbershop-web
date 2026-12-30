import { randomBytes } from "node:crypto";
import {
  ERROR_CODES,
  type AvailabilityQuery,
  type AvailabilityResponse,
  type BarberUpdateBookingStatusBody,
  type BookingResponse,
  type CreateBookingBody,
  type GuestLookupBody,
  type ListAdminBookingsQuery,
  type ListBarberBookingsQuery,
  type ListCustomerBookingsQuery,
} from "@barbershop/shared";
import { lockBarberForUpdate, pool, withTransaction } from "../../db/pool.js";
import { AppError } from "../../errors/app-error.js";
import type { AuthenticatedUser } from "../../middleware/auth.js";
import type { BarberAvailabilityPolicy } from "../contracts.js";
import {
  findActiveBookingsForBarberInRange,
  findBarberById,
  findBookingByCodeAndPhone,
  findBookingById,
  findBookingStatusSnapshotById,
  findServiceById,
  hasBarberBookingConflict,
  hasCustomerBookingConflict,
  insertBooking,
  isDuplicateEntryError,
  listBookings,
  updateBookingStatusConditional,
  type BookingDetailRow,
} from "./booking.repository.js";
import {
  addCalendarDays,
  checkAdvanceBookingWindow,
  generateDailySlots,
  getShopDayRange,
  isTimestampAlignedToSlotGrid,
  toShopDateString,
  toShopIsoString,
  toShopMysqlDateTime,
} from "./slot-engine.js";
import { assertBarberCanTransitionStatus } from "./state-machine.js";

const MS_PER_MINUTE = 60_000;
const MAX_BOOKING_CODE_ATTEMPTS = 5;
const BOOKING_CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

function generateBookingCode(): string {
  const bytes = randomBytes(6);
  let suffix = "";
  for (let i = 0; i < bytes.length; i += 1) {
    const byte = bytes[i];
    if (byte === undefined) {
      continue;
    }
    const ch = BOOKING_CODE_ALPHABET[byte % BOOKING_CODE_ALPHABET.length];
    if (ch !== undefined) {
      suffix += ch;
    }
  }
  return `BB-${suffix}`;
}

function serializeBooking(row: BookingDetailRow): BookingResponse {
  return {
    id: row.id,
    bookingCode: row.bookingCode,
    barberId: row.barberId,
    barberName: row.barberName,
    customerId: row.customerId,
    customerName: row.customerName,
    customerPhoneNumber: row.customerPhoneNumber,
    note: row.note,
    serviceId: row.serviceId,
    serviceName: row.serviceName,
    servicePrice: row.servicePrice,
    durationMinutes: row.durationMinutes,
    status: row.status,
    startTime: toShopIsoString(row.startTimeMs),
    endTime: toShopIsoString(row.endTimeMs),
  };
}

function resolveDateFilters(params: {
  date?: string;
  from?: string;
  to?: string;
}): { startFromSql?: string; startBeforeSql?: string } {
  if (params.date !== undefined) {
    const range = getShopDayRange(params.date);
    return {
      startFromSql: range.startSql,
      startBeforeSql: range.endExclusiveSql,
    };
  }

  if (
    params.from !== undefined &&
    params.to !== undefined &&
    params.from > params.to
  ) {
    throw new AppError(
      400,
      ERROR_CODES.VALIDATION_ERROR,
      "Invalid date range: 'from' must not be after 'to'",
    );
  }

  return {
    ...(params.from !== undefined
      ? { startFromSql: `${params.from} 00:00:00` }
      : {}),
    ...(params.to !== undefined
      ? { startBeforeSql: `${addCalendarDays(params.to, 1)} 00:00:00` }
      : {}),
  };
}

export type BookingService = {
  getAvailability(query: AvailabilityQuery): Promise<AvailabilityResponse>;
  createBooking(
    body: CreateBookingBody,
    authUser?: AuthenticatedUser,
  ): Promise<BookingResponse>;
  lookupGuestBooking(body: GuestLookupBody): Promise<BookingResponse>;
  listCustomerBookings(
    customerId: number,
    query: ListCustomerBookingsQuery,
  ): Promise<BookingResponse[]>;
  listBarberBookings(
    barberId: number,
    query: ListBarberBookingsQuery,
  ): Promise<BookingResponse[]>;
  updateBarberBookingStatus(
    barberId: number,
    bookingId: number,
    body: BarberUpdateBookingStatusBody,
  ): Promise<BookingResponse>;
  listAdminBookings(query: ListAdminBookingsQuery): Promise<BookingResponse[]>;
};

export function createBookingService(
  availabilityPolicy: BarberAvailabilityPolicy,
): BookingService {
  return {
    async getAvailability(
      query: AvailabilityQuery,
    ): Promise<AvailabilityResponse> {
      const conn = await pool.getConnection();
      try {
        const [service, barber] = await Promise.all([
          findServiceById(conn, query.serviceId),
          findBarberById(conn, query.barberId),
        ]);

        if (service === null || !service.isActive) {
          throw new AppError(
            404,
            ERROR_CODES.NOT_FOUND,
            "Active service not found",
          );
        }
        if (barber === null || !barber.isActive) {
          throw new AppError(
            404,
            ERROR_CODES.NOT_FOUND,
            "Active barber not found",
          );
        }

        const working = await availabilityPolicy.getEffectiveWorkingWindows(
          conn,
          query.barberId,
          query.date,
        );

        const dayRange = getShopDayRange(query.date);
        const existingBookings = working.isShopOpen
          ? await findActiveBookingsForBarberInRange(
              conn,
              query.barberId,
              dayRange.startSql,
              dayRange.endExclusiveSql,
            )
          : [];

        const slots = generateDailySlots({
          date: query.date,
          openTime: working.shopConfig.openTime,
          closeTime: working.shopConfig.closeTime,
          durationMinutes: service.durationMinutes,
          isShopOpen: working.isShopOpen,
          workingWindows: working.windows.map((window) => ({
            startMs: window.start.getTime(),
            endMs: window.end.getTime(),
          })),
          existingBookings,
          nowMs: Date.now(),
          minAdvanceBookingMinutes: working.shopConfig.minAdvanceBookingMinutes,
          maxAdvanceBookingDays: working.shopConfig.maxAdvanceBookingDays,
        });

        return {
          date: query.date,
          barberId: query.barberId,
          serviceId: query.serviceId,
          durationMinutes: service.durationMinutes,
          isShopOpen: working.isShopOpen,
          slots,
        };
      } finally {
        conn.release();
      }
    },

    async createBooking(
      body: CreateBookingBody,
      authUser?: AuthenticatedUser,
    ): Promise<BookingResponse> {
      const startTimeMs = Date.parse(body.startTime);
      if (Number.isNaN(startTimeMs)) {
        throw new AppError(
          400,
          ERROR_CODES.VALIDATION_ERROR,
          "Invalid booking start time",
        );
      }
      if (!isTimestampAlignedToSlotGrid(startTimeMs)) {
        throw new AppError(
          422,
          ERROR_CODES.SLOT_UNAVAILABLE,
          "Booking start time must align to the 15-minute slot grid",
        );
      }

      const bookingDate = toShopDateString(startTimeMs);
      const normalizedNote =
        body.note !== undefined && body.note !== null && body.note.length > 0
          ? body.note
          : null;
      const customerId = authUser?.role === "CUSTOMER" ? authUser.id : null;

      return withTransaction(async (conn) => {
        const lockedBarber = await lockBarberForUpdate(conn, body.barberId);
        if (lockedBarber === null) {
          throw new AppError(404, ERROR_CODES.NOT_FOUND, "Barber not found");
        }
        if (!lockedBarber.isActive) {
          throw new AppError(
            422,
            ERROR_CODES.SLOT_UNAVAILABLE,
            "Selected barber is currently inactive",
          );
        }

        const service = await findServiceById(conn, body.serviceId);
        if (service === null) {
          throw new AppError(404, ERROR_CODES.NOT_FOUND, "Service not found");
        }
        if (!service.isActive) {
          throw new AppError(
            422,
            ERROR_CODES.SLOT_UNAVAILABLE,
            "Selected service is currently inactive",
          );
        }

        const endTimeMs =
          startTimeMs + service.durationMinutes * MS_PER_MINUTE;

        const working = await availabilityPolicy.getEffectiveWorkingWindows(
          conn,
          body.barberId,
          bookingDate,
        );

        const advanceCheck = checkAdvanceBookingWindow({
          startTimeMs,
          date: bookingDate,
          nowMs: Date.now(),
          minAdvanceBookingMinutes: working.shopConfig.minAdvanceBookingMinutes,
          maxAdvanceBookingDays: working.shopConfig.maxAdvanceBookingDays,
        });
        if (advanceCheck === "OUT_OF_RANGE") {
          throw new AppError(
            422,
            ERROR_CODES.SLOT_UNAVAILABLE,
            "Selected date exceeds the maximum advance booking window",
          );
        }
        if (advanceCheck === "TOO_SOON") {
          throw new AppError(
            422,
            ERROR_CODES.SLOT_UNAVAILABLE,
            "Selected time violates the minimum advance booking requirement",
          );
        }

        await availabilityPolicy.assertIntervalWithinWorkingHours(
          conn,
          body.barberId,
          new Date(startTimeMs),
          new Date(endTimeMs),
        );

        const startSql = toShopMysqlDateTime(startTimeMs);
        const endSql = toShopMysqlDateTime(endTimeMs);

        const hasBarberConflict = await hasBarberBookingConflict(
          conn,
          body.barberId,
          startSql,
          endSql,
        );
        if (hasBarberConflict) {
          throw new AppError(
            409,
            ERROR_CODES.BOOKING_CONFLICT,
            "This time slot has already been booked",
          );
        }

        const hasCustomerConflict = await hasCustomerBookingConflict(conn, {
          phoneNumber: body.phoneNumber,
          customerId,
          startSql,
          endSql,
        });
        if (hasCustomerConflict) {
          throw new AppError(
            409,
            ERROR_CODES.CUSTOMER_OVERLAP,
            "Customer already has another overlapping active booking",
          );
        }

        let insertedId: number | null = null;
        for (let attempt = 1; attempt <= MAX_BOOKING_CODE_ATTEMPTS; attempt += 1) {
          try {
            insertedId = await insertBooking(conn, {
              bookingCode: generateBookingCode(),
              barberId: body.barberId,
              customerId,
              customerName: body.customerName,
              customerPhoneNumber: body.phoneNumber,
              note: normalizedNote,
              serviceId: service.id,
              serviceName: service.name,
              servicePrice: service.price,
              durationMinutes: service.durationMinutes,
              startSql,
            });
            break;
          } catch (error: unknown) {
            if (
              isDuplicateEntryError(error) &&
              attempt < MAX_BOOKING_CODE_ATTEMPTS
            ) {
              continue;
            }
            throw error;
          }
        }

        if (insertedId === null) {
          throw new AppError(
            500,
            ERROR_CODES.INTERNAL_ERROR,
            "Could not generate a unique booking code",
          );
        }

        const created = await findBookingById(conn, insertedId);
        if (created === null) {
          throw new AppError(
            500,
            ERROR_CODES.INTERNAL_ERROR,
            "Failed to load created booking",
          );
        }
        return serializeBooking(created);
      });
    },

    async lookupGuestBooking(body: GuestLookupBody): Promise<BookingResponse> {
      const booking = await findBookingByCodeAndPhone(
        pool,
        body.bookingCode.toUpperCase(),
        body.phoneNumber,
      );
      if (booking === null) {
        throw new AppError(
          404,
          ERROR_CODES.GUEST_VERIFICATION_FAILED,
          "Booking code and phone number do not match",
        );
      }
      return serializeBooking(booking);
    },

    async listCustomerBookings(
      customerId: number,
      query: ListCustomerBookingsQuery,
    ): Promise<BookingResponse[]> {
      const dateFilters = resolveDateFilters({
        from: query.from,
        to: query.to,
      });
      const rows = await listBookings(
        pool,
        {
          customerId,
          ...(query.status !== undefined ? { status: query.status } : {}),
          ...dateFilters,
        },
        "DESC",
      );
      return rows.map(serializeBooking);
    },

    async listBarberBookings(
      barberId: number,
      query: ListBarberBookingsQuery,
    ): Promise<BookingResponse[]> {
      const dateFilters = resolveDateFilters({ date: query.date });
      const rows = await listBookings(
        pool,
        {
          barberId,
          ...(query.status !== undefined ? { status: query.status } : {}),
          ...dateFilters,
        },
        "ASC",
      );
      return rows.map(serializeBooking);
    },

    async updateBarberBookingStatus(
      barberId: number,
      bookingId: number,
      body: BarberUpdateBookingStatusBody,
    ): Promise<BookingResponse> {
      const existing = await findBookingStatusSnapshotById(pool, bookingId);
      if (existing === null) {
        throw new AppError(404, ERROR_CODES.NOT_FOUND, "Booking not found");
      }
      if (existing.barberId !== barberId) {
        throw new AppError(
          403,
          ERROR_CODES.FORBIDDEN,
          "You can only update bookings assigned to you",
        );
      }

      assertBarberCanTransitionStatus({
        currentStatus: existing.status,
        targetStatus: body.status,
        startTimeMs: existing.startTimeMs,
        nowMs: Date.now(),
      });

      const updated = await updateBookingStatusConditional(pool, {
        id: bookingId,
        barberId,
        expectedStatus: existing.status,
        targetStatus: body.status,
      });
      if (!updated) {
        throw new AppError(
          409,
          ERROR_CODES.INVALID_STATUS_TRANSITION,
          "Booking status was modified concurrently, please refresh",
        );
      }

      const detail = await findBookingById(pool, bookingId);
      if (detail === null) {
        throw new AppError(404, ERROR_CODES.NOT_FOUND, "Booking not found");
      }
      return serializeBooking(detail);
    },

    async listAdminBookings(
      query: ListAdminBookingsQuery,
    ): Promise<BookingResponse[]> {
      const dateFilters = resolveDateFilters({
        date: query.date,
        from: query.from,
        to: query.to,
      });
      const rows = await listBookings(
        pool,
        {
          ...(query.barberId !== undefined ? { barberId: query.barberId } : {}),
          ...(query.status !== undefined ? { status: query.status } : {}),
          ...(query.phone !== undefined ? { phoneLike: query.phone } : {}),
          ...dateFilters,
        },
        "DESC",
      );
      return rows.map(serializeBooking);
    },
  };
}