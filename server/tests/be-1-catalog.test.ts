import assert from "node:assert/strict";
import { after, before, beforeEach, describe, it } from "node:test";
import { closePool } from "../src/db/pool.js";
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
  type TestServerHandle,
} from "./helpers/test-env.js";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function nextShopDate(): string {
  const shifted = new Date(Date.now() + 7 * 60 * 60 * 1000);
  shifted.setUTCDate(shifted.getUTCDate() + 1);
  while (shifted.getUTCDay() === 0) {
    shifted.setUTCDate(shifted.getUTCDate() + 1);
  }
  const year = shifted.getUTCFullYear();
  const month = String(shifted.getUTCMonth() + 1).padStart(2, "0");
  const day = String(shifted.getUTCDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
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

describe("BE-1: shop info, catalog, admin services/barbers, BarberAvailabilityPolicy", () => {
  let server: TestServerHandle;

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
  });

  after(async () => {
    await server.close();
    await closePool();
  });

  it("serves public shop info, active services, and active barbers", async () => {
    const shopRes = await server.request("/api/v1/shop/info");
    assert.equal(shopRes.status, 200);
    assert.ok(isRecord(shopRes.body) && isRecord(shopRes.body["data"]));
    assert.equal(shopRes.body["data"]["openTime"], "08:30");
    assert.equal(shopRes.body["data"]["closeTime"], "20:30");
    assert.equal(shopRes.body["data"]["minAdvanceBookingMinutes"], 30);
    assert.equal(shopRes.body["data"]["maxAdvanceBookingDays"], 30);
    assert.deepEqual(shopRes.body["data"]["workDays"], [
      "MON",
      "TUE",
      "WED",
      "THU",
      "FRI",
      "SAT",
      "SUN",
    ]);

    const servicesRes = await server.request("/api/v1/services");
    assert.equal(servicesRes.status, 200);
    assert.ok(isRecord(servicesRes.body) && Array.isArray(servicesRes.body["data"]));
    assert.equal(servicesRes.body["data"].length, 3);

    const barbersRes = await server.request("/api/v1/barbers");
    assert.equal(barbersRes.status, 200);
    assert.ok(isRecord(barbersRes.body) && Array.isArray(barbersRes.body["data"]));
    assert.equal(barbersRes.body["data"].length, 2);
    for (const barber of barbersRes.body["data"]) {
      assert.ok(isRecord(barber));
      assert.equal("passwordHash" in barber, false);
      assert.equal("password_hash" in barber, false);
      assert.equal("phoneNumber" in barber, false);
    }
  });

  it("TC-14: restricts admin catalog/staff endpoints to ADMIN and validates input", async () => {
    const customerRes = await server.request("/api/v1/auth/register", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: "Customer",
        phoneNumber: "0911111111",
        password: "secret123",
      }),
    });
    assert.equal(customerRes.status, 201);
    const customerCookie = extractCookiePair(customerRes.setCookies);
    const barberCookie = await login(server, "0900000002", "barber123");

    for (const cookie of [customerCookie, barberCookie]) {
      const adminServices = await server.request("/api/v1/admin/services", {
        cookie,
      });
      assert.equal(adminServices.status, 403);

      const adminBarbers = await server.request("/api/v1/admin/barbers", {
        cookie,
      });
      assert.equal(adminBarbers.status, 403);

      const patchBarber = await server.request("/api/v1/admin/barbers/1", {
        method: "PATCH",
        cookie,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: "Hack" }),
      });
      assert.equal(patchBarber.status, 403);
    }

    const adminCookie = await login(server, "0900000001", "admin123");

    const invalidService = await server.request("/api/v1/admin/services", {
      method: "POST",
      cookie: adminCookie,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: "Bad",
        price: 100000,
        durationMinutes: 20,
      }),
    });
    assert.equal(invalidService.status, 400);

    const invalidUpdate = await server.request("/api/v1/admin/services/1", {
      method: "PATCH",
      cookie: adminCookie,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({}),
    });
    assert.equal(invalidUpdate.status, 400);
  });

  it("TC-06/TC-13: admin manages services and barbers without mutating booking snapshots", async () => {
    const adminCookie = await login(server, "0900000001", "admin123");

    const createServiceRes = await server.request("/api/v1/admin/services", {
      method: "POST",
      cookie: adminCookie,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: "Cắt gội",
        description: "Gói test",
        price: 100000,
        durationMinutes: 45,
      }),
    });
    assert.equal(createServiceRes.status, 201);
    assert.ok(isRecord(createServiceRes.body) && isRecord(createServiceRes.body["data"]));
    const serviceId = createServiceRes.body["data"]["id"];
    assert.equal(typeof serviceId, "number");

    // Book a slot with the newly created service before admin edits it
    const [usersRows] = await (await import("../src/db/pool.js")).pool.execute(
      "SELECT id FROM users WHERE phone_number = ?",
      ["0900000002"],
    );
    assert.ok(Array.isArray(usersRows) && usersRows.length === 1);
    const barberRow = usersRows[0];
    assert.ok(isRecord(barberRow));
    const barberId = Number(barberRow["id"]);
    const date = nextShopDate();

    const availabilityRes = await server.request(
      `/api/v1/availability?serviceId=${serviceId}&barberId=${barberId}&date=${date}`,
    );
    assert.equal(
      availabilityRes.status,
      200,
      JSON.stringify(availabilityRes.body),
    );
    assert.ok(
      isRecord(availabilityRes.body) && isRecord(availabilityRes.body["data"]),
    );
    assert.equal(availabilityRes.body["data"]["isShopOpen"], true);
    const slots = availabilityRes.body["data"]["slots"];
    assert.ok(Array.isArray(slots) && slots.length > 0);
    const firstAvailable = slots.find(
      (slot) => isRecord(slot) && slot["status"] === "AVAILABLE",
    );
    assert.ok(isRecord(firstAvailable));

    const bookingRes = await server.request("/api/v1/bookings", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        serviceId,
        barberId,
        startTime: firstAvailable["startTime"],
        customerName: "Khach Test",
        phoneNumber: "0912345678",
      }),
    });
    assert.equal(bookingRes.status, 201);
    assert.ok(isRecord(bookingRes.body) && isRecord(bookingRes.body["data"]));
    const bookingCode = bookingRes.body["data"]["bookingCode"];
    assert.equal(typeof bookingCode, "string");

    const updateServiceRes = await server.request(
      `/api/v1/admin/services/${serviceId}`,
      {
        method: "PATCH",
        cookie: adminCookie,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: "Cắt gội mới",
          price: 150000,
          durationMinutes: 60,
          isActive: false,
        }),
      },
    );
    assert.equal(updateServiceRes.status, 200);
    assert.ok(isRecord(updateServiceRes.body) && isRecord(updateServiceRes.body["data"]));
    assert.equal(updateServiceRes.body["data"]["price"], 150000);
    assert.equal(updateServiceRes.body["data"]["durationMinutes"], 60);
    assert.equal(updateServiceRes.body["data"]["isActive"], false);

    const publicServices = await server.request("/api/v1/services");
    assert.ok(isRecord(publicServices.body) && Array.isArray(publicServices.body["data"]));
    assert.equal(
      publicServices.body["data"].some(
        (service) => isRecord(service) && service["id"] === serviceId,
      ),
      false,
    );

    const adminServices = await server.request("/api/v1/admin/services", {
      cookie: adminCookie,
    });
    assert.ok(isRecord(adminServices.body) && Array.isArray(adminServices.body["data"]));
    assert.equal(
      adminServices.body["data"].some(
        (service) => isRecord(service) && service["id"] === serviceId,
      ),
      true,
    );

    const lookupRes = await server.request("/api/v1/bookings/guest/lookup", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ bookingCode, phoneNumber: "0912345678" }),
    });
    assert.equal(lookupRes.status, 200);
    assert.ok(isRecord(lookupRes.body) && isRecord(lookupRes.body["data"]));
    assert.equal(lookupRes.body["data"]["serviceName"], "Cắt gội");
    assert.equal(lookupRes.body["data"]["servicePrice"], 100000);
    assert.equal(lookupRes.body["data"]["durationMinutes"], 45);

    const missingServiceRes = await server.request(
      "/api/v1/admin/services/999999",
      {
        method: "PATCH",
        cookie: adminCookie,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: "Nope" }),
      },
    );
    assert.equal(missingServiceRes.status, 404);

    const createBarberRes = await server.request("/api/v1/admin/barbers", {
      method: "POST",
      cookie: adminCookie,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: "Thợ Mới",
        phoneNumber: "0900000099",
        password: "barber456",
      }),
    });
    assert.equal(createBarberRes.status, 201);
    assert.ok(isRecord(createBarberRes.body) && isRecord(createBarberRes.body["data"]));
    const newBarberId = createBarberRes.body["data"]["id"];
    assert.equal("passwordHash" in createBarberRes.body["data"], false);
    assert.equal(createBarberRes.body["data"]["isActive"], true);

    const duplicateBarberRes = await server.request(
      "/api/v1/admin/barbers",
      {
        method: "POST",
        cookie: adminCookie,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: "Trùng SĐT",
          phoneNumber: "0900000099",
          password: "barber456",
        }),
      },
    );
    assert.equal(duplicateBarberRes.status, 409);
    assert.ok(
      isRecord(duplicateBarberRes.body) &&
        isRecord(duplicateBarberRes.body["error"]),
    );
    assert.equal(
      duplicateBarberRes.body["error"]["code"],
      "PHONE_ALREADY_EXISTS",
    );

    const patchBarberRes = await server.request(
      `/api/v1/admin/barbers/${newBarberId}`,
      {
        method: "PATCH",
        cookie: adminCookie,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: "Thợ Đổi Tên", isActive: false }),
      },
    );
    assert.equal(patchBarberRes.status, 200);
    assert.ok(isRecord(patchBarberRes.body) && isRecord(patchBarberRes.body["data"]));
    assert.equal(patchBarberRes.body["data"]["name"], "Thợ Đổi Tên");
    assert.equal(patchBarberRes.body["data"]["isActive"], false);

    const publicBarbers = await server.request("/api/v1/barbers");
    assert.ok(isRecord(publicBarbers.body) && Array.isArray(publicBarbers.body["data"]));
    assert.equal(
      publicBarbers.body["data"].some(
        (barber) => isRecord(barber) && barber["id"] === newBarberId,
      ),
      false,
    );

    const adminBarbers = await server.request("/api/v1/admin/barbers", {
      cookie: adminCookie,
    });
    assert.ok(isRecord(adminBarbers.body) && Array.isArray(adminBarbers.body["data"]));
    assert.equal(
      adminBarbers.body["data"].some(
        (barber) => isRecord(barber) && barber["id"] === newBarberId,
      ),
      true,
    );

    const missingBarberRes = await server.request(
      "/api/v1/admin/barbers/999999",
      {
        method: "PATCH",
        cookie: adminCookie,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: "Nope" }),
      },
    );
    assert.equal(missingBarberRes.status, 404);
  });
});
