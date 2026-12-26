import type { PoolConnection } from "mysql2/promise";
import type { ShopConfig } from "@barbershop/shared";

export type TimeInterval = {
  start: Date;
  end: Date;
};

export type EffectiveWorkingWindowsResult = {
  isShopOpen: boolean;
  closedReason: "SHOP_CLOSED" | "HOLIDAY" | null;
  holidayReason: string | null;
  shopConfig: ShopConfig;
  windows: TimeInterval[];
};

export interface BarberAvailabilityPolicy {
  getEffectiveWorkingWindows(
    conn: PoolConnection,
    barberId: number,
    date: string,
  ): Promise<EffectiveWorkingWindowsResult>;
  assertIntervalWithinWorkingHours(
    conn: PoolConnection,
    barberId: number,
    startTime: Date,
    endTime: Date,
  ): Promise<void>;
}
