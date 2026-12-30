import { Router } from "express";
import {
  availabilityQuerySchema,
  barberUpdateBookingStatusBodySchema,
  createBookingBodySchema,
  guestLookupBodySchema,
  idParamSchema,
  listAdminBookingsQuerySchema,
  listBarberBookingsQuerySchema,
  listCustomerBookingsQuerySchema,
} from "@barbershop/shared";
import { optionalAuth, requireAuth, requireRole } from "../../middleware/auth.js";
import { validate } from "../../middleware/validate.js";
import type { BarberAvailabilityPolicy } from "../contracts.js";
import { createBookingController } from "./booking.controller.js";
import { createBookingService } from "./booking.service.js";

export function createBookingsRouter(
  availabilityPolicy: BarberAvailabilityPolicy,
): Router {
  const router = Router();
  const service = createBookingService(availabilityPolicy);
  const controller = createBookingController(service);

  router.get(
    "/availability",
    validate({ query: availabilityQuerySchema }),
    controller.getAvailability,
  );

  router.post(
    "/bookings",
    optionalAuth,
    validate({ body: createBookingBodySchema }),
    controller.createBooking,
  );

  router.post(
    "/bookings/guest/lookup",
    validate({ body: guestLookupBodySchema }),
    controller.lookupGuestBooking,
  );

  router.get(
    "/me/bookings",
    requireAuth,
    requireRole("CUSTOMER"),
    validate({ query: listCustomerBookingsQuerySchema }),
    controller.listCustomerBookings,
  );

  router.get(
    "/barber/bookings",
    requireAuth,
    requireRole("BARBER"),
    validate({ query: listBarberBookingsQuerySchema }),
    controller.listBarberBookings,
  );

  router.patch(
    "/barber/bookings/:id/status",
    requireAuth,
    requireRole("BARBER"),
    validate({
      params: idParamSchema,
      body: barberUpdateBookingStatusBodySchema,
    }),
    controller.updateBarberBookingStatus,
  );

  router.get(
    "/admin/bookings",
    requireAuth,
    requireRole("ADMIN"),
    validate({ query: listAdminBookingsQuerySchema }),
    controller.listAdminBookings,
  );

  return router;
}