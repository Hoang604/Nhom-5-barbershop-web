import type { Request, Response } from "express";
import {
  ERROR_CODES,
  availabilityQuerySchema,
  barberUpdateBookingStatusBodySchema,
  createBookingBodySchema,
  guestLookupBodySchema,
  idParamSchema,
  listAdminBookingsQuerySchema,
  listBarberBookingsQuerySchema,
  listCustomerBookingsQuerySchema,
} from "@barbershop/shared";
import { AppError } from "../../errors/app-error.js";
import type { BookingService } from "./booking.service.js";

export function createBookingController(bookingService: BookingService) {
  return {
    async getAvailability(req: Request, res: Response): Promise<void> {
      const query = availabilityQuerySchema.parse(req.validatedQuery);
      const data = await bookingService.getAvailability(query);
      res.status(200).json({ data });
    },

    async createBooking(req: Request, res: Response): Promise<void> {
      const body = createBookingBodySchema.parse(req.body);
      const data = await bookingService.createBooking(body, req.authUser);
      res.status(201).json({ data });
    },

    async lookupGuestBooking(req: Request, res: Response): Promise<void> {
      const body = guestLookupBodySchema.parse(req.body);
      const data = await bookingService.lookupGuestBooking(body);
      res.status(200).json({ data });
    },

    async listCustomerBookings(req: Request, res: Response): Promise<void> {
      if (req.authUser === undefined) {
        throw new AppError(
          401,
          ERROR_CODES.UNAUTHORIZED,
          "Authentication required",
        );
      }
      const query = listCustomerBookingsQuerySchema.parse(req.validatedQuery);
      const data = await bookingService.listCustomerBookings(
        req.authUser.id,
        query,
      );
      res.status(200).json({ data });
    },

    async listBarberBookings(req: Request, res: Response): Promise<void> {
      if (req.authUser === undefined) {
        throw new AppError(
          401,
          ERROR_CODES.UNAUTHORIZED,
          "Authentication required",
        );
      }
      const query = listBarberBookingsQuerySchema.parse(req.validatedQuery);
      const data = await bookingService.listBarberBookings(
        req.authUser.id,
        query,
      );
      res.status(200).json({ data });
    },

    async updateBarberBookingStatus(
      req: Request,
      res: Response,
    ): Promise<void> {
      if (req.authUser === undefined) {
        throw new AppError(
          401,
          ERROR_CODES.UNAUTHORIZED,
          "Authentication required",
        );
      }
      const { id } = idParamSchema.parse(req.validatedParams);
      const body = barberUpdateBookingStatusBodySchema.parse(req.body);
      const data = await bookingService.updateBarberBookingStatus(
        req.authUser.id,
        id,
        body,
      );
      res.status(200).json({ data });
    },

    async listAdminBookings(req: Request, res: Response): Promise<void> {
      const query = listAdminBookingsQuerySchema.parse(req.validatedQuery);
      const data = await bookingService.listAdminBookings(query);
      res.status(200).json({ data });
    },
  };
}