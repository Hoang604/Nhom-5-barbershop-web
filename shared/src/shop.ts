import { z } from "zod";
import { DAYS_OF_WEEK } from "./constants.js";
import { dateStringSchema, timeStringSchema } from "./primitives.js";

export const dayOfWeekSchema = z.enum(DAYS_OF_WEEK);

export const shopConfigSchema = z.object({
  openTime: timeStringSchema,
  closeTime: timeStringSchema,
  workDays: z.array(dayOfWeekSchema).min(1),
  minAdvanceBookingMinutes: z.number().int().nonnegative(),
  maxAdvanceBookingDays: z.number().int().positive(),
});
export type ShopConfig = z.infer<typeof shopConfigSchema>;

export const shopHolidaySchema = z.object({
  closedDate: dateStringSchema,
  reason: z.string().trim().min(1).max(255),
});
export type ShopHoliday = z.infer<typeof shopHolidaySchema>;

export const publicShopInfoSchema = shopConfigSchema.extend({
  upcomingHolidays: z.array(shopHolidaySchema),
});
export type PublicShopInfo = z.infer<typeof publicShopInfoSchema>;
