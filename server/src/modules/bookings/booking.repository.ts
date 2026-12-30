import type { Pool, PoolConnection } from "mysql2/promise";
import {
  ACTIVE_BOOKING_STATUSES,
  BOOKING_STATUSES,
  type BookingStatus,
} from "@barbershop/shared";
import { parseMysqlDateTimeToMs, type TimeRangeMs } from "./slot-engine.js";

export type DbExecutor = Pool | PoolConnection;

export type ServiceSnapshotRow = {
  id: number;
  name: string;
  price: number;
  durationMinutes: number;
  isActive: boolean;
};

export type BarberSummaryRow = {
  id: number;
  name: string;
  isActive: boolean;
};

export type BookingDetailRow = {
  id: number;
  bookingCode: string;
  barberId: number;
  barberName: string;
  customerId: number | null;
  customerName: string;
  customerPhoneNumber: string;
  note: string | null;
  serviceId: number;
  serviceName: string;
  servicePrice: number;
  durationMinutes: number;
  status: BookingStatus;
  startTimeMs: number;
  endTimeMs: number;
};

export type BookingStatusSnapshotRow = {
  id: number;
  barberId: number;
  status: BookingStatus;
  startTimeMs: number;
};

export type InsertBookingInput = {
  bookingCode: string;
  barberId: number;
  customerId: number | null;
  customerName: string;
  customerPhoneNumber: string;
  note: string | null;
  serviceId: number;
  serviceName: string;
  servicePrice: number;
  durationMinutes: number;
  startSql: string;
};

export type BookingListFilters = {
  customerId?: number;
  barberId?: number;
  status?: BookingStatus;
  startFromSql?: string;
  startBeforeSql?: string;
  phoneLike?: string;
};

const BOOKING_SELECT_SQL = `
  SELECT
    b.id,
    b.booking_code,
    b.barber_id,
    u.name AS barber_name,
    b.customer_id,
    b.customer_name,
    b.customer_phone_number,
    b.note,
    b.service_id,
    b.service_name,
    b.service_price,
    b.duration_minutes,
    b.status,
    DATE_FORMAT(b.start_time, '%Y-%m-%d %H:%i:%s') AS start_time,
    DATE_FORMAT(b.end_time, '%Y-%m-%d %H:%i:%s') AS end_time
  FROM bookings b
  INNER JOIN users u ON u.id = b.barber_id
`;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function isBookingStatus(value: unknown): value is BookingStatus {
  return (
    typeof value === "string" &&
    BOOKING_STATUSES.some((status) => status === value)
  );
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

function parseServiceRow(row: unknown): ServiceSnapshotRow {
  if (!isRecord(row)) {
    throw new Error("Invalid service row returned from MySQL");
  }
  const name = row["name"];
  if (typeof name !== "string") {
    throw new Error("Malformed service name in database");
  }
  return {
    id: parsePositiveInt(row["id"], "services.id"),
    name,
    price: parseNonNegativeInt(row["price"], "services.price"),
    durationMinutes: parsePositiveInt(
      row["duration_minutes"],
      "services.duration_minutes",
    ),
    isActive: parseBooleanFlag(row["is_active"], "services.is_active"),
  };
}

function parseBarberSummaryRow(row: unknown): BarberSummaryRow {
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
    isActive: parseBooleanFlag(row["is_active"], "users.is_active"),
  };
}

function parseBookingDetailRow(row: unknown): BookingDetailRow {
  if (!isRecord(row)) {
    throw new Error("Invalid booking row returned from MySQL");
  }
  const bookingCode = row["booking_code"];
  const barberName = row["barber_name"];
  const rawCustomerId = row["customer_id"];
  const customerName = row["customer_name"];
  const customerPhoneNumber = row["customer_phone_number"];
  const rawNote = row["note"];
  const serviceName = row["service_name"];
  const status = row["status"];
  const startTimeRaw = row["start_time"];
  const endTimeRaw = row["end_time"];

  if (
    typeof bookingCode !== "string" ||
    typeof barberName !== "string" ||
    typeof customerName !== "string" ||
    typeof customerPhoneNumber !== "string" ||
    (rawNote !== null && typeof rawNote !== "string") ||
    typeof serviceName !== "string" ||
    !isBookingStatus(status) ||
    typeof startTimeRaw !== "string" ||
    typeof endTimeRaw !== "string"
  ) {
    throw new Error("Malformed booking record in database");
  }

  const customerId =
    rawCustomerId === null
      ? null
      : parsePositiveInt(rawCustomerId, "bookings.customer_id");

  return {
    id: parsePositiveInt(row["id"], "bookings.id"),
    bookingCode,
    barberId: parsePositiveInt(row["barber_id"], "bookings.barber_id"),
    barberName,
    customerId,
    customerName,
    customerPhoneNumber,
    note: rawNote,
    serviceId: parsePositiveInt(row["service_id"], "bookings.service_id"),
    serviceName,
    servicePrice: parseNonNegativeInt(
      row["service_price"],
      "bookings.service_price",
    ),
    durationMinutes: parsePositiveInt(
      row["duration_minutes"],
      "bookings.duration_minutes",
    ),
    status,
    startTimeMs: parseMysqlDateTimeToMs(startTimeRaw),
    endTimeMs: parseMysqlDateTimeToMs(endTimeRaw),
  };
}

function parseBookingStatusSnapshotRow(row: unknown): BookingStatusSnapshotRow {
  if (!isRecord(row)) {
    throw new Error("Invalid booking status row returned from MySQL");
  }
  const status = row["status"];
  const startTimeRaw = row["start_time"];
  if (!isBookingStatus(status) || typeof startTimeRaw !== "string") {
    throw new Error("Malformed booking status snapshot in database");
  }
  return {
    id: parsePositiveInt(row["id"], "bookings.id"),
    barberId: parsePositiveInt(row["barber_id"], "bookings.barber_id"),
    status,
    startTimeMs: parseMysqlDateTimeToMs(startTimeRaw),
  };
}

function parseTimeRangeRow(row: unknown): TimeRangeMs {
  if (!isRecord(row)) {
    throw new Error("Invalid booking interval row returned from MySQL");
  }
  const startTimeRaw = row["start_time"];
  const endTimeRaw = row["end_time"];
  if (typeof startTimeRaw !== "string" || typeof endTimeRaw !== "string") {
    throw new Error("Malformed booking interval timestamps in database");
  }
  return {
    startMs: parseMysqlDateTimeToMs(startTimeRaw),
    endMs: parseMysqlDateTimeToMs(endTimeRaw),
  };
}

function extractInsertId(result: unknown): number {
  if (!isRecord(result) || typeof result["insertId"] !== "number") {
    throw new Error("MySQL insert did not return a numeric insertId");
  }
  return result["insertId"];
}

function extractAffectedRows(result: unknown): number {
  if (!isRecord(result) || typeof result["affectedRows"] !== "number") {
    throw new Error("MySQL update did not return numeric affectedRows");
  }
  return result["affectedRows"];
}

function escapeLikePattern(value: string): string {
  return value.replace(/[\\%_]/g, "\\$&");
}

export function isDuplicateEntryError(error: unknown): boolean {
  if (!isRecord(error)) {
    return false;
  }
  return error["code"] === "ER_DUP_ENTRY" || error["errno"] === 1062;
}

export async function findServiceById(
  executor: DbExecutor,
  serviceId: number,
): Promise<ServiceSnapshotRow | null> {
  const [rows] = await executor.execute(
    `SELECT id, name, price, duration_minutes, is_active
     FROM services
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

export async function findBarberById(
  executor: DbExecutor,
  barberId: number,
): Promise<BarberSummaryRow | null> {
  const [rows] = await executor.execute(
    `SELECT id, name, is_active
     FROM users
     WHERE id = ? AND role = 'BARBER'
     LIMIT 1`,
    [barberId],
  );
  if (!Array.isArray(rows) || rows.length === 0) {
    return null;
  }
  const first = rows[0];
  return first === undefined ? null : parseBarberSummaryRow(first);
}

export async function findActiveBookingsForBarberInRange(
  executor: DbExecutor,
  barberId: number,
  rangeStartSql: string,
  rangeEndExclusiveSql: string,
): Promise<TimeRangeMs[]> {
  const [rows] = await executor.execute(
    `SELECT
       DATE_FORMAT(start_time, '%Y-%m-%d %H:%i:%s') AS start_time,
       DATE_FORMAT(end_time, '%Y-%m-%d %H:%i:%s') AS end_time
     FROM bookings
     WHERE barber_id = ?
       AND status IN (?, ?)
       AND start_time < ?
       AND end_time > ?
     ORDER BY start_time ASC`,
    [
      barberId,
      ACTIVE_BOOKING_STATUSES[0],
      ACTIVE_BOOKING_STATUSES[1],
      rangeEndExclusiveSql,
      rangeStartSql,
    ],
  );
  if (!Array.isArray(rows)) {
    throw new Error("Unexpected query result when reading barber bookings");
  }
  return rows.map(parseTimeRangeRow);
}

export async function hasBarberBookingConflict(
  conn: PoolConnection,
  barberId: number,
  startSql: string,
  endSql: string,
): Promise<boolean> {
  const [rows] = await conn.execute(
    `SELECT id
     FROM bookings
     WHERE barber_id = ?
       AND status IN (?, ?)
       AND start_time < ?
       AND end_time > ?
     LIMIT 1`,
    [
      barberId,
      ACTIVE_BOOKING_STATUSES[0],
      ACTIVE_BOOKING_STATUSES[1],
      endSql,
      startSql,
    ],
  );
  return Array.isArray(rows) && rows.length > 0;
}

export async function hasCustomerBookingConflict(
  conn: PoolConnection,
  params: {
    phoneNumber: string;
    customerId: number | null;
    startSql: string;
    endSql: string;
  },
): Promise<boolean> {
  if (params.customerId !== null) {
    const [rows] = await conn.execute(
      `SELECT id
       FROM bookings
       WHERE status IN (?, ?)
         AND start_time < ?
         AND end_time > ?
         AND (customer_phone_number = ? OR customer_id = ?)
       LIMIT 1`,
      [
        ACTIVE_BOOKING_STATUSES[0],
        ACTIVE_BOOKING_STATUSES[1],
        params.endSql,
        params.startSql,
        params.phoneNumber,
        params.customerId,
      ],
    );
    return Array.isArray(rows) && rows.length > 0;
  }

  const [rows] = await conn.execute(
    `SELECT id
     FROM bookings
     WHERE status IN (?, ?)
       AND start_time < ?
       AND end_time > ?
       AND customer_phone_number = ?
     LIMIT 1`,
    [
      ACTIVE_BOOKING_STATUSES[0],
      ACTIVE_BOOKING_STATUSES[1],
      params.endSql,
      params.startSql,
      params.phoneNumber,
    ],
  );
  return Array.isArray(rows) && rows.length > 0;
}

export async function insertBooking(
  conn: PoolConnection,
  input: InsertBookingInput,
): Promise<number> {
  const [result] = await conn.execute(
    `INSERT INTO bookings (
       booking_code,
       barber_id,
       barber_role,
       customer_id,
       customer_name,
       customer_phone_number,
       note,
       service_id,
       service_name,
       service_price,
       duration_minutes,
       status,
       start_time
     )
     VALUES (?, ?, 'BARBER', ?, ?, ?, ?, ?, ?, ?, ?, 'CONFIRMED', ?)`,
    [
      input.bookingCode,
      input.barberId,
      input.customerId,
      input.customerName,
      input.customerPhoneNumber,
      input.note,
      input.serviceId,
      input.serviceName,
      input.servicePrice,
      input.durationMinutes,
      input.startSql,
    ],
  );
  return extractInsertId(result);
}

export async function findBookingById(
  executor: DbExecutor,
  bookingId: number,
): Promise<BookingDetailRow | null> {
  const [rows] = await executor.execute(
    `${BOOKING_SELECT_SQL}
     WHERE b.id = ?
     LIMIT 1`,
    [bookingId],
  );
  if (!Array.isArray(rows) || rows.length === 0) {
    return null;
  }
  const first = rows[0];
  return first === undefined ? null : parseBookingDetailRow(first);
}

export async function findBookingByCodeAndPhone(
  executor: DbExecutor,
  bookingCode: string,
  phoneNumber: string,
): Promise<BookingDetailRow | null> {
  const [rows] = await executor.execute(
    `${BOOKING_SELECT_SQL}
     WHERE b.booking_code = ? AND b.customer_phone_number = ?
     LIMIT 1`,
    [bookingCode, phoneNumber],
  );
  if (!Array.isArray(rows) || rows.length === 0) {
    return null;
  }
  const first = rows[0];
  return first === undefined ? null : parseBookingDetailRow(first);
}

export async function findBookingStatusSnapshotById(
  executor: DbExecutor,
  bookingId: number,
): Promise<BookingStatusSnapshotRow | null> {
  const [rows] = await executor.execute(
    `SELECT
       id,
       barber_id,
       status,
       DATE_FORMAT(start_time, '%Y-%m-%d %H:%i:%s') AS start_time
     FROM bookings
     WHERE id = ?
     LIMIT 1`,
    [bookingId],
  );
  if (!Array.isArray(rows) || rows.length === 0) {
    return null;
  }
  const first = rows[0];
  return first === undefined ? null : parseBookingStatusSnapshotRow(first);
}

export async function updateBookingStatusConditional(
  executor: DbExecutor,
  params: {
    id: number;
    barberId: number;
    expectedStatus: BookingStatus;
    targetStatus: BookingStatus;
  },
): Promise<boolean> {
  const [result] = await executor.execute(
    `UPDATE bookings
     SET status = ?
     WHERE id = ? AND barber_id = ? AND status = ?`,
    [params.targetStatus, params.id, params.barberId, params.expectedStatus],
  );
  return extractAffectedRows(result) > 0;
}

export async function listBookings(
  executor: DbExecutor,
  filters: BookingListFilters,
  direction: "ASC" | "DESC",
): Promise<BookingDetailRow[]> {
  const clauses: string[] = [];
  const params: Array<string | number> = [];

  if (filters.customerId !== undefined) {
    clauses.push("b.customer_id = ?");
    params.push(filters.customerId);
  }
  if (filters.barberId !== undefined) {
    clauses.push("b.barber_id = ?");
    params.push(filters.barberId);
  }
  if (filters.status !== undefined) {
    clauses.push("b.status = ?");
    params.push(filters.status);
  }
  if (filters.startFromSql !== undefined) {
    clauses.push("b.start_time >= ?");
    params.push(filters.startFromSql);
  }
  if (filters.startBeforeSql !== undefined) {
    clauses.push("b.start_time < ?");
    params.push(filters.startBeforeSql);
  }
  if (filters.phoneLike !== undefined) {
    clauses.push("b.customer_phone_number LIKE ? ESCAPE '\\\\'");
    params.push(`%${escapeLikePattern(filters.phoneLike)}%`);
  }

  const whereSql = clauses.length > 0 ? `WHERE ${clauses.join(" AND ")}` : "";
  const orderSql =
    direction === "ASC"
      ? "ORDER BY b.start_time ASC, b.id ASC"
      : "ORDER BY b.start_time DESC, b.id DESC";

  const [rows] = await executor.execute(
    `${BOOKING_SELECT_SQL}
     ${whereSql}
     ${orderSql}`,
    params,
  );
  if (!Array.isArray(rows)) {
    throw new Error("Unexpected query result when listing bookings");
  }
  return rows.map(parseBookingDetailRow);
}