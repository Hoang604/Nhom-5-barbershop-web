import {
  ERROR_CODES,
  evaluateBookingStatusTransition,
  type BookingStatus,
} from "@barbershop/shared";
import { AppError } from "../../errors/app-error.js";

export function assertBarberCanTransitionStatus(params: {
  currentStatus: BookingStatus;
  targetStatus: BookingStatus;
  startTimeMs: number;
  nowMs: number;
}): void {
  const evaluation = evaluateBookingStatusTransition(params);
  if (evaluation.allowed) {
    return;
  }

  if (evaluation.code === "BOOKING_NOT_STARTED") {
    throw new AppError(
      409,
      ERROR_CODES.BOOKING_NOT_STARTED,
      "Cannot update booking status before the scheduled start time",
    );
  }

  throw new AppError(
    409,
    ERROR_CODES.INVALID_STATUS_TRANSITION,
    `Cannot transition booking status from ${params.currentStatus} to ${params.targetStatus}`,
  );
}