import {
  ACTIVE_BOOKING_STATUSES,
  BOOKING_STATUSES,
  type ActiveBookingStatus,
  type BookingStatus,
} from "./constants.js";

const BARBER_TRANSITIONS: Readonly<
  Record<BookingStatus, readonly BookingStatus[]>
> = {
  CONFIRMED: ["IN_PROGRESS", "COMPLETED", "NO_SHOW"],
  IN_PROGRESS: ["COMPLETED"],
  COMPLETED: [],
  NO_SHOW: [],
};

export function isActiveBookingStatus(
  status: BookingStatus,
): status is ActiveBookingStatus {
  return ACTIVE_BOOKING_STATUSES.some((activeStatus) => activeStatus === status);
}

export type TransitionEvaluation =
  | { allowed: true }
  | {
      allowed: false;
      code:
        | "BOOKING_NOT_STARTED"
        | "INVALID_STATUS_TRANSITION";
    };

export function evaluateBookingStatusTransition(params: {
  currentStatus: BookingStatus;
  targetStatus: BookingStatus;
  startTimeMs: number;
  nowMs: number;
}): TransitionEvaluation {
  const { currentStatus, targetStatus, startTimeMs, nowMs } = params;

  if (!BARBER_TRANSITIONS[currentStatus].includes(targetStatus)) {
    return { allowed: false, code: "INVALID_STATUS_TRANSITION" };
  }
  if (nowMs < startTimeMs) {
    return { allowed: false, code: "BOOKING_NOT_STARTED" };
  }
  return { allowed: true };
}

export function getAllowedNextStatuses(params: {
  currentStatus: BookingStatus;
  startTimeMs: number;
  nowMs: number;
}): BookingStatus[] {
  return BOOKING_STATUSES.filter(
    (targetStatus) =>
      evaluateBookingStatusTransition({ ...params, targetStatus }).allowed,
  );
}
