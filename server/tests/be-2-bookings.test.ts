import assert from "node:assert/strict";
import { after, before, beforeEach, describe, it } from "node:test";
import { closePool, pool } from "../src/db/pool.js";
import { seedDatabase } from "../src/db/seed.js";
import { adminStaffRouter } from "../src/modules/admin-staff/admin-staff.routes.js";
import { barberAvailabilityPolicy } from "../src/modules/barber-schedule/availability-policy.js";
import { createBookingsRouter } from "../src/modules/bookings/booking.routes.js";
import { catalogRouter } from "../src/modules/catalog/catalog.routes.js";
import { shopRouter } from "../src/modules/shop/shop.routes.js";
import {
  extractCookiePair,
  resetDatabase,
  startTestServer,
  type TestResponse,
  type TestServerHandle,
} from "./helpers/test-env.js";

const SHOP_OFFSET_MS = 7 * 60 * 60 * 1000;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function formatShopDate(shifted: Date): string {
  const year = shifted.getUTCFullYear();
  const month = String(shifted.getUTCMonth() + 1).padStart(2, "0");
  const day = String(shifted.getUTCDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function shopDateOffset(days: number): string {
  const shifted = new Date(Date.now() + SHOP_OFFSET_MS);
  shifted.setUTCDate(shifted.getUTCDate() + days);
  return formatShopDate(shifted);
}

function nextOpenDate(): string {
  for (let offset = 1; offset <= 8; offset += 1) {
    const shifted = new Date(Date.now() + SHOP_OFFSET_MS);
    shifted.setUTCDate(shifted.getUTCDate() + offset);
    if (shifted.getUTCDay() !== 0) {
      return formatShopDate(shifted);
    }
  }
  throw new Error("Could not find a non-Sunday date within 8 days");
}

function nextSundayDate(): string {
  for (let offset = 1; offset <= 8; offset += 1) {
    const shifted = new Date(Date.now() + SHOP_OFFSET_MS);
    shifted.setUTCDate(shifted.getUTCDate() + offset);
    if (shifted.getUTCDay() === 0) {
      return formatShopDate(shifted);
    }
  }
  throw new Error("Could not find a Sunday within 8 days");
}

type Fixtures = {
  service30: { id: number; price: number; durationMinutes: number };
  service45: { id: number; price: number; durationMinutes: number };
  barber1: number;
  barber2: number;
};

async function getFixtures(): Promise<Fixtures> {
  const [serviceRows] = await pool.execute(
    "SELECT id, price, duration_minutes FROM services ORDER BY id ASC",
  );
  assert.ok(Array.isArray(serviceRows));
  const parsedServices = serviceRows.map((row) => {
    assert.ok(isRecord(row));
    return {
      id: Number(row["id"]),
      price: Number(row["price"]),
      durationMinutes: Number(row["duration_minutes"]),
    };
  });
  const service30 = parsedServices.find((s) => s.durationMinutes === 30);
  const service45 = parsedServices.find((s) => s.durationMinutes === 45);
  assert.ok(service30 !== undefined && service45 !== undefined);

  const [barberRows] = await pool.execute(
    "SELECT id FROM users WHERE role = 'BARBER' ORDER BY id ASC",
  );
  assert.ok(Array.isArray(barberRows) && barberRows.length === 2);
  const [firstBarber, secondBarber] = barberRows;
  assert.ok(isRecord(firstBarber) && isRecord(secondBarber));

  return {
    service30,
    service45,
    barber1: Number(firstBarber["id"]),
    barber2: Number(secondBarber["id"]),
  };
}

async function login(
  server: TestServerHandle,
  phoneNumber: string,
  password: string,
): Promise<string> {
  const res = await server.request("/api/v1/auth/login", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ phoneNumber, password }),
  });
  assert.equal(res.status, 200);
  return extractCookiePair(res.setCookies);
}

function jsonRequest(
  server: TestServerHandle,
  path: string,
  method: string,
  body: unknown,
  cookie?: string,
): Promise<TestResponse> {
  return server.request(path, {
    method,
    ...(cookie !== undefined ? { cookie } : {}),
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

function bookingBody(params: {
  serviceId: number;
  barberId: number;
  startTime: string;
  phoneNumber: string;
  customerName?: string;
}): Record<string, unknown> {
  return {
    serviceId: params.serviceId,
    barberId: params.barberId,
    startTime: params.startTime,
    customerName: params.customerName ?? "Khach Test",
    phoneNumber: params.phoneNumber,
  };
}

function getSlot(
  slots: unknown[],
  date: string,
  hhmm: string,
): Record<string, unknown> {
  const found = slots.find(
    (slot) =>
      isRecord(slot) &&
      typeof slot["startTime"] === "string" &&
      slot["startTime"].startsWith(`${date}T${hhmm}:00`),
  );
  assert.ok(isRecord(found), `Slot ${date} ${hhmm} not found`);
  return found;
}

describe("BE-2: slot availability, bookings, lookup, barber status, and admin listing", () => {
  let server: TestServerHandle;
  let fixtures: Fixtures;

  before(async () => {
    server = await startTestServer({
      mountExtraRoutes(apiV1) {
        apiV1.use(shopRouter);
        apiV1.use(catalogRouter);
        apiV1.use(adminStaffRouter);
        apiV1.use(createBookingsRouter(barberAvailabilityPolicy));
      },
    });
  });

  beforeEach(async () => {
    await resetDatabase();
    await seedDatabase();
    fixtures = await getFixtures();
  });

  after(async () => {
    await server.close();
    await closePool();
  });

  it("TC-01: availability grid marks OUTSIDE_SCHEDULE and BOOKED slots correctly", async () => {
    const date = nextOpenDate();

    const beforeRes = await server.request(
      `/api/v1/availability?serviceId=${fixtures.service45.id}&barberId=${fixtures.barber1}&date=${date}`,
    );
    assert.equal(beforeRes.status, 200);
    assert.ok(isRecord(beforeRes.body) && isRecord(beforeRes.body["data"]));
    const data = beforeRes.body["data"];
    assert.equal(data["isShopOpen"], true);
    assert.equal(data["durationMinutes"], 45);
    assert.ok(Array.isArray(data["slots"]));
    const slotsBefore = data["slots"];

    assert.equal(getSlot(slotsBefore, date, "08:30")["reason"], "OUTSIDE_SCHEDULE");
    assert.equal(getSlot(slotsBefore, date, "09:00")["status"], "AVAILABLE");
    assert.equal(getSlot(slotsBefore, date, "18:30")["reason"], "OUTSIDE_SCHEDULE");
    assert.equal(getSlot(slotsBefore, date, "18:15")["status"], "AVAILABLE");

    const bookingRes = await jsonRequest(
      server,
      "/api/v1/bookings",
      "POST",
      bookingBody({
        serviceId: fixtures.service45.id,
        barberId: fixtures.barber1,
        startTime: `${date}T10:00:00+07:00`,
        phoneNumber: "0933333333",
      }),
    );
    assert.equal(bookingRes.status, 201);
    assert.ok(isRecord(bookingRes.body) && isRecord(bookingRes.body["data"]));
    assert.equal(bookingRes.body["data"]["customerId"], null);
    assert.equal(bookingRes.body["data"]["status"], "CONFIRMED");
    assert.equal(bookingRes.body["data"]["durationMinutes"], 45);
    assert.equal(typeof bookingRes.body["data"]["bookingCode"], "string");

    const afterRes = await server.request(
      `/api/v1/availability?serviceId=${fixtures.service45.id}&barberId=${fixtures.barber1}&date=${date}`,
    );
    assert.equal(afterRes.status, 200);
    assert.ok(isRecord(afterRes.body) && isRecord(afterRes.body["data"]));
    const slotsAfter = afterRes.body["data"]["slots"];
    assert.ok(Array.isArray(slotsAfter));

    assert.equal(getSlot(slotsAfter, date, "10:00")["reason"], "BOOKED");
    assert.equal(getSlot(slotsAfter, date, "10:30")["reason"], "BOOKED");
    assert.equal(getSlot(slotsAfter, date, "09:00")["status"], "AVAILABLE");
    assert.equal(getSlot(slotsAfter, date, "11:00")["status"], "AVAILABLE");
  });

  it("TC-02: rejects past/too-soon, beyond max window, misaligned, and Sunday slots", async () => {
    const pastRes = await server.request(
      `/api/v1/availability?serviceId=${fixtures.service30.id}&barberId=${fixtures.barber1}&date=2020-01-01`,
    );
    assert.equal(pastRes.status, 200);
    assert.ok(isRecord(pastRes.body) && isRecord(pastRes.body["data"]));
    const pastSlots = pastRes.body["data"]["slots"];
    assert.ok(Array.isArray(pastSlots) && pastSlots.length > 0);
    for (const slot of pastSlots) {
      assert.ok(isRecord(slot));
      assert.equal(slot["status"], "UNAVAILABLE");
      assert.equal(slot["reason"], "TOO_SOON");
    }

    const farDate = shopDateOffset(45);
    const farRes = await server.request(
      `/api/v1/availability?serviceId=${fixtures.service30.id}&barberId=${fixtures.barber1}&date=${farDate}`,
    );
    assert.equal(farRes.status, 200);
    assert.ok(isRecord(farRes.body) && isRecord(farRes.body["data"]));
    const farSlots = farRes.body["data"]["slots"];
    assert.ok(Array.isArray(farSlots) && farSlots.length > 0);
    for (const slot of farSlots) {
      assert.ok(isRecord(slot));
      assert.equal(slot["reason"], "OUT_OF_RANGE");
    }

    await pool.execute(
      "UPDATE shop_config SET work_days = 'MON,TUE,WED,THU,FRI,SAT' WHERE id = 1",
    );
    const sunday = nextSundayDate();
    const sundayRes = await server.request(
      `/api/v1/availability?serviceId=${fixtures.service30.id}&barberId=${fixtures.barber1}&date=${sunday}`,
    );
    assert.equal(sundayRes.status, 200);
    assert.ok(isRecord(sundayRes.body) && isRecord(sundayRes.body["data"]));
    assert.equal(sundayRes.body["data"]["isShopOpen"], false);
    const sundaySlots = sundayRes.body["data"]["slots"];
    assert.ok(Array.isArray(sundaySlots) && sundaySlots.length > 0);
    for (const slot of sundaySlots) {
      assert.ok(isRecord(slot));
      assert.equal(slot["reason"], "SHOP_CLOSED");
    }

    const date = nextOpenDate();
    const pastBooking = await jsonRequest(
      server,
      "/api/v1/bookings",
      "POST",
      bookingBody({
        serviceId: fixtures.service30.id,
        barberId: fixtures.barber1,
        startTime: "2020-01-01T10:00:00+07:00",
        phoneNumber: "0933333333",
      }),
    );
    assert.equal(pastBooking.status, 422);
    assert.ok(isRecord(pastBooking.body) && isRecord(pastBooking.body["error"]));
    assert.equal(pastBooking.body["error"]["code"], "SLOT_UNAVAILABLE");

    const misaligned = await jsonRequest(
      server,
      "/api/v1/bookings",
      "POST",
      bookingBody({
        serviceId: fixtures.service30.id,
        barberId: fixtures.barber1,
        startTime: `${date}T10:07:00+07:00`,
        phoneNumber: "0933333333",
      }),
    );
    assert.equal(misaligned.status, 422);

    const sundayBooking = await jsonRequest(
      server,
      "/api/v1/bookings",
      "POST",
      bookingBody({
        serviceId: fixtures.service30.id,
        barberId: fixtures.barber1,
        startTime: `${sunday}T10:00:00+07:00`,
        phoneNumber: "0933333333",
      }),
    );
    assert.equal(sundayBooking.status, 422);
  });

  it("TC-03/07/08: guest booking stores snapshot and lookup requires matching code and phone", async () => {
    const date = nextOpenDate();
    const createRes = await jsonRequest(
      server,
      "/api/v1/bookings",
      "POST",
      bookingBody({
        serviceId: fixtures.service45.id,
        barberId: fixtures.barber1,
        startTime: `${date}T10:00:00+07:00`,
        phoneNumber: "0944444444",
        customerName: "Khach Guest",
      }),
    );
    assert.equal(createRes.status, 201);
    assert.ok(isRecord(createRes.body) && isRecord(createRes.body["data"]));
    const created = createRes.body["data"];
    assert.equal(created["status"], "CONFIRMED");
    assert.equal(created["customerId"], null);
    assert.equal(created["customerName"], "Khach Guest");
    assert.equal(created["customerPhoneNumber"], "0944444444");
    assert.equal(created["servicePrice"], fixtures.service45.price);
    assert.equal(created["durationMinutes"], 45);
    assert.equal(created["startTime"], `${date}T10:00:00+07:00`);
    assert.equal(created["endTime"], `${date}T10:45:00+07:00`);
    assert.equal(typeof created["bookingCode"], "string");

    const lookupRes = await jsonRequest(
      server,
      "/api/v1/bookings/guest/lookup",
      "POST",
      { bookingCode: created["bookingCode"], phoneNumber: "0944444444" },
    );
    assert.equal(lookupRes.status, 200);
    assert.ok(isRecord(lookupRes.body) && isRecord(lookupRes.body["data"]));
    assert.equal(lookupRes.body["data"]["id"], created["id"]);

    const wrongPhone = await jsonRequest(
      server,
      "/api/v1/bookings/guest/lookup",
      "POST",
      { bookingCode: created["bookingCode"], phoneNumber: "0999999999" },
    );
    assert.equal(wrongPhone.status, 404);
    assert.ok(isRecord(wrongPhone.body) && isRecord(wrongPhone.body["error"]));
    assert.equal(wrongPhone.body["error"]["code"], "GUEST_VERIFICATION_FAILED");

    const wrongCode = await jsonRequest(
      server,
      "/api/v1/bookings/guest/lookup",
      "POST",
      { bookingCode: "BB-NOPE00", phoneNumber: "0944444444" },
    );
    assert.equal(wrongCode.status, 404);
    assert.ok(isRecord(wrongCode.body) && isRecord(wrongCode.body["error"]));
    assert.equal(wrongCode.body["error"]["code"], "GUEST_VERIFICATION_FAILED");
  });

  it("TC-04: concurrent bookings for the same barber slot produce one 201 and one 409", async () => {
    const date = nextOpenDate();
    const startTime = `${date}T11:00:00+07:00`;

    const [first, second] = await Promise.all([
      jsonRequest(
        server,
        "/api/v1/bookings",
        "POST",
        bookingBody({
          serviceId: fixtures.service30.id,
          barberId: fixtures.barber1,
          startTime,
          phoneNumber: "0951111111",
        }),
      ),
      jsonRequest(
        server,
        "/api/v1/bookings",
        "POST",
        bookingBody({
          serviceId: fixtures.service30.id,
          barberId: fixtures.barber1,
          startTime,
          phoneNumber: "0952222222",
        }),
      ),
    ]);

    const statuses = [first.status, second.status].sort((a, b) => a - b);
    assert.deepEqual(statuses, [201, 409]);

    const conflict = first.status === 409 ? first : second;
    assert.ok(isRecord(conflict.body) && isRecord(conflict.body["error"]));
    assert.equal(conflict.body["error"]["code"], "BOOKING_CONFLICT");

    const [rows] = await pool.execute(
      `SELECT id FROM bookings
       WHERE barber_id = ? AND start_time = ? AND status IN ('CONFIRMED', 'IN_PROGRESS')`,
      [fixtures.barber1, `${date} 11:00:00`],
    );
    assert.ok(Array.isArray(rows));
    assert.equal(rows.length, 1);
  });

  it("TC-05: blocks overlapping bookings of the same phone or same customer account", async () => {
    const date = nextOpenDate();

    const first = await jsonRequest(
      server,
      "/api/v1/bookings",
      "POST",
      bookingBody({
        serviceId: fixtures.service45.id,
        barberId: fixtures.barber1,
        startTime: `${date}T10:00:00+07:00`,
        phoneNumber: "0901234567",
      }),
    );
    assert.equal(first.status, 201);

    const overlapOtherBarber = await jsonRequest(
      server,
      "/api/v1/bookings",
      "POST",
      bookingBody({
        serviceId: fixtures.service30.id,
        barberId: fixtures.barber2,
        startTime: `${date}T10:30:00+07:00`,
        phoneNumber: "0901234567",
      }),
    );
    assert.equal(overlapOtherBarber.status, 409);
    assert.ok(
      isRecord(overlapOtherBarber.body) &&
        isRecord(overlapOtherBarber.body["error"]),
    );
    assert.equal(
      overlapOtherBarber.body["error"]["code"],
      "CUSTOMER_OVERLAP",
    );

    const registerRes = await jsonRequest(
      server,
      "/api/v1/auth/register",
      "POST",
      {
        name: "Khach Tai Khoan",
        phoneNumber: "0922222222",
        password: "secret123",
      },
    );
    assert.equal(registerRes.status, 201);
    const customerCookie = extractCookiePair(registerRes.setCookies);

    const customerFirst = await jsonRequest(
      server,
      "/api/v1/bookings",
      "POST",
      bookingBody({
        serviceId: fixtures.service30.id,
        barberId: fixtures.barber1,
        startTime: `${date}T12:00:00+07:00`,
        phoneNumber: "0922222222",
      }),
      customerCookie,
    );
    assert.equal(customerFirst.status, 201);
    assert.ok(
      isRecord(customerFirst.body) && isRecord(customerFirst.body["data"]),
    );
    assert.equal(
      typeof customerFirst.body["data"]["customerId"],
      "number",
    );

    // Same customer account, different submitted phone: overlap must still be caught by customer_id
    const customerOverlap = await jsonRequest(
      server,
      "/api/v1/bookings",
      "POST",
      bookingBody({
        serviceId: fixtures.service30.id,
        barberId: fixtures.barber2,
        startTime: `${date}T12:00:00+07:00`,
        phoneNumber: "0987654321",
      }),
      customerCookie,
    );
    assert.equal(customerOverlap.status, 409);
    assert.ok(
      isRecord(customerOverlap.body) &&
        isRecord(customerOverlap.body["error"]),
    );
    assert.equal(customerOverlap.body["error"]["code"], "CUSTOMER_OVERLAP");
  });

  it("TC-10/11/12: barber status lifecycle enforces start time, transitions, ownership, and validation", async () => {
    const date = nextOpenDate();
    const createRes = await jsonRequest(
      server,
      "/api/v1/bookings",
      "POST",
      bookingBody({
        serviceId: fixtures.service30.id,
        barberId: fixtures.barber1,
        startTime: `${date}T10:00:00+07:00`,
        phoneNumber: "0967777777",
      }),
    );
    assert.equal(createRes.status, 201);
    assert.ok(isRecord(createRes.body) && isRecord(createRes.body["data"]));
    const bookingId = createRes.body["data"]["id"];
    assert.equal(typeof bookingId, "number");

    const barber1Cookie = await login(server, "0900000002", "barber123");
    const barber2Cookie = await login(server, "0900000003", "barber123");
    const statusPath = `/api/v1/barber/bookings/${bookingId}/status`;

    const beforeStart = await jsonRequest(
      server,
      statusPath,
      "PATCH",
      { status: "IN_PROGRESS" },
      barber1Cookie,
    );
    assert.equal(beforeStart.status, 409);
    assert.ok(isRecord(beforeStart.body) && isRecord(beforeStart.body["error"]));
    assert.equal(beforeStart.body["error"]["code"], "BOOKING_NOT_STARTED");

    const invalidStatus = await jsonRequest(
      server,
      statusPath,
      "PATCH",
      { status: "CONFIRMED" },
      barber1Cookie,
    );
    assert.equal(invalidStatus.status, 400);
    assert.ok(
      isRecord(invalidStatus.body) && isRecord(invalidStatus.body["error"]),
    );
    assert.equal(invalidStatus.body["error"]["code"], "VALIDATION_ERROR");

    const otherBarber = await jsonRequest(
      server,
      statusPath,
      "PATCH",
      { status: "IN_PROGRESS" },
      barber2Cookie,
    );
    assert.equal(otherBarber.status, 403);
    assert.ok(
      isRecord(otherBarber.body) && isRecord(otherBarber.body["error"]),
    );
    assert.equal(otherBarber.body["error"]["code"], "FORBIDDEN");

    const missingBooking = await jsonRequest(
      server,
      "/api/v1/barber/bookings/999999/status",
      "PATCH",
      { status: "IN_PROGRESS" },
      barber1Cookie,
    );
    assert.equal(missingBooking.status, 404);
    assert.ok(
      isRecord(missingBooking.body) && isRecord(missingBooking.body["error"]),
    );
    assert.equal(missingBooking.body["error"]["code"], "NOT_FOUND");

    await pool.execute(
      "UPDATE bookings SET start_time = DATE_SUB(NOW(), INTERVAL 1 DAY) WHERE id = ?",
      [bookingId],
    );

    const inProgress = await jsonRequest(
      server,
      statusPath,
      "PATCH",
      { status: "IN_PROGRESS" },
      barber1Cookie,
    );
    assert.equal(inProgress.status, 200);
    assert.ok(isRecord(inProgress.body) && isRecord(inProgress.body["data"]));
    assert.equal(inProgress.body["data"]["status"], "IN_PROGRESS");

    const completed = await jsonRequest(
      server,
      statusPath,
      "PATCH",
      { status: "COMPLETED" },
      barber1Cookie,
    );
    assert.equal(completed.status, 200);
    assert.ok(isRecord(completed.body) && isRecord(completed.body["data"]));
    assert.equal(completed.body["data"]["status"], "COMPLETED");

    const invalidAfterComplete = await jsonRequest(
      server,
      statusPath,
      "PATCH",
      { status: "NO_SHOW" },
      barber1Cookie,
    );
    assert.equal(invalidAfterComplete.status, 409);
    assert.ok(
      isRecord(invalidAfterComplete.body) &&
        isRecord(invalidAfterComplete.body["error"]),
    );
    assert.equal(
      invalidAfterComplete.body["error"]["code"],
      "INVALID_STATUS_TRANSITION",
    );

    const secondCreate = await jsonRequest(
      server,
      "/api/v1/bookings",
      "POST",
      bookingBody({
        serviceId: fixtures.service30.id,
        barberId: fixtures.barber1,
        startTime: `${date}T11:00:00+07:00`,
        phoneNumber: "0968888888",
      }),
    );
    assert.equal(secondCreate.status, 201);
    assert.ok(
      isRecord(secondCreate.body) && isRecord(secondCreate.body["data"]),
    );
    const secondId = secondCreate.body["data"]["id"];
    assert.equal(typeof secondId, "number");
    await pool.execute(
      "UPDATE bookings SET start_time = DATE_SUB(NOW(), INTERVAL 1 DAY) WHERE id = ?",
      [secondId],
    );

    const noShow = await jsonRequest(
      server,
      `/api/v1/barber/bookings/${secondId}/status`,
      "PATCH",
      { status: "NO_SHOW" },
      barber1Cookie,
    );
    assert.equal(noShow.status, 200);
    assert.ok(isRecord(noShow.body) && isRecord(noShow.body["data"]));
    assert.equal(noShow.body["data"]["status"], "NO_SHOW");
  });

  it("lists bookings for customer, barber, and admin with filters and RBAC", async () => {
    const date = nextOpenDate();

    const registerRes = await jsonRequest(
      server,
      "/api/v1/auth/register",
      "POST",
      {
        name: "Khach List",
        phoneNumber: "0955555555",
        password: "secret123",
      },
    );
    assert.equal(registerRes.status, 201);
    const customerCookie = extractCookiePair(registerRes.setCookies);

    const customerBooking = await jsonRequest(
      server,
      "/api/v1/bookings",
      "POST",
      bookingBody({
        serviceId: fixtures.service30.id,
        barberId: fixtures.barber1,
        startTime: `${date}T10:00:00+07:00`,
        phoneNumber: "0955555555",
        customerName: "Khach List",
      }),
      customerCookie,
    );
    assert.equal(customerBooking.status, 201);
    assert.ok(
      isRecord(customerBooking.body) && isRecord(customerBooking.body["data"]),
    );
    const customerBookingId = customerBooking.body["data"]["id"];

    const guestBooking = await jsonRequest(
      server,
      "/api/v1/bookings",
      "POST",
      bookingBody({
        serviceId: fixtures.service45.id,
        barberId: fixtures.barber2,
        startTime: `${date}T11:00:00+07:00`,
        phoneNumber: "0966666666",
      }),
    );
    assert.equal(guestBooking.status, 201);

    const barber1Cookie = await login(server, "0900000002", "barber123");
    const adminCookie = await login(server, "0900000001", "admin123");

    const meRes = await server.request("/api/v1/me/bookings", {
      cookie: customerCookie,
    });
    assert.equal(meRes.status, 200);
    assert.ok(isRecord(meRes.body) && Array.isArray(meRes.body["data"]));
    assert.equal(meRes.body["data"].length, 1);
    assert.equal(meRes.body["data"][0]["id"], customerBookingId);

    const meFiltered = await server.request(
      `/api/v1/me/bookings?status=CONFIRMED&from=${date}&to=${date}`,
      { cookie: customerCookie },
    );
    assert.equal(meFiltered.status, 200);
    assert.ok(isRecord(meFiltered.body) && Array.isArray(meFiltered.body["data"]));
    assert.equal(meFiltered.body["data"].length, 1);

    const meCompleted = await server.request(
      "/api/v1/me/bookings?status=COMPLETED",
      { cookie: customerCookie },
    );
    assert.equal(meCompleted.status, 200);
    assert.ok(
      isRecord(meCompleted.body) && Array.isArray(meCompleted.body["data"]),
    );
    assert.equal(meCompleted.body["data"].length, 0);

    const badRange = await server.request(
      `/api/v1/me/bookings?from=${date}&to=2020-01-01`,
      { cookie: customerCookie },
    );
    assert.equal(badRange.status, 400);

    const barberList = await server.request(
      `/api/v1/barber/bookings?date=${date}`,
      { cookie: barber1Cookie },
    );
    assert.equal(barberList.status, 200);
    assert.ok(
      isRecord(barberList.body) && Array.isArray(barberList.body["data"]),
    );
    assert.equal(barberList.body["data"].length, 1);
    assert.equal(barberList.body["data"][0]["id"], customerBookingId);

    const barberOtherDate = await server.request(
      "/api/v1/barber/bookings?date=2020-01-01",
      { cookie: barber1Cookie },
    );
    assert.equal(barberOtherDate.status, 200);
    assert.ok(
      isRecord(barberOtherDate.body) &&
        Array.isArray(barberOtherDate.body["data"]),
    );
    assert.equal(barberOtherDate.body["data"].length, 0);

    const barberFilteredStatus = await server.request(
      "/api/v1/barber/bookings?status=NO_SHOW",
      { cookie: barber1Cookie },
    );
    assert.equal(barberFilteredStatus.status, 200);
    assert.ok(
      isRecord(barberFilteredStatus.body) &&
        Array.isArray(barberFilteredStatus.body["data"]),
    );
    assert.equal(barberFilteredStatus.body["data"].length, 0);

    const adminList = await server.request(
      `/api/v1/admin/bookings?date=${date}`,
      { cookie: adminCookie },
    );
    assert.equal(adminList.status, 200);
    assert.ok(isRecord(adminList.body) && Array.isArray(adminList.body["data"]));
    assert.equal(adminList.body["data"].length, 2);
    for (const row of adminList.body["data"]) {
      assert.ok(isRecord(row));
      assert.equal(typeof row["barberName"], "string");
      assert.ok(String(row["barberName"]).length > 0);
    }

    const adminByBarber = await server.request(
      `/api/v1/admin/bookings?barberId=${fixtures.barber2}`,
      { cookie: adminCookie },
    );
    assert.equal(adminByBarber.status, 200);
    assert.ok(
      isRecord(adminByBarber.body) && Array.isArray(adminByBarber.body["data"]),
    );
    assert.equal(adminByBarber.body["data"].length, 1);
    assert.equal(adminByBarber.body["data"][0]["barberId"], fixtures.barber2);

    const adminByPhone = await server.request(
      "/api/v1/admin/bookings?phone=0966",
      { cookie: adminCookie },
    );
    assert.equal(adminByPhone.status, 200);
    assert.ok(
      isRecord(adminByPhone.body) && Array.isArray(adminByPhone.body["data"]),
    );
    assert.equal(adminByPhone.body["data"].length, 1);
    assert.equal(
      adminByPhone.body["data"][0]["customerPhoneNumber"],
      "0966666666",
    );

    // RBAC checks across booking portals
    assert.equal(
      (await server.request("/api/v1/barber/bookings", { cookie: customerCookie }))
        .status,
      403,
    );
    assert.equal(
      (await server.request("/api/v1/me/bookings", { cookie: barber1Cookie }))
        .status,
      403,
    );
    assert.equal(
      (await server.request("/api/v1/admin/bookings", { cookie: customerCookie }))
        .status,
      403,
    );
    assert.equal(
      (await server.request("/api/v1/admin/bookings", { cookie: barber1Cookie }))
        .status,
      403,
    );
  });
});
