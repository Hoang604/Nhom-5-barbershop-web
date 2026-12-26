import { z } from "zod";
import { DAYS_OF_WEEK } from "./constants.js";
import { timeStringSchema } from "./primitives.js";

export const dayOfWeekSchema = z.enum(DAYS_OF_WEEK);

export const shopConfigSchema = z.object({
  openTime: timeStringSchema,
  closeTime: timeStringSchema,
  workDays: z.array(dayOfWeekSchema).min(1),
  minAdvanceBookingMinutes: z.number().int().nonnegative(),
  maxAdvanceBookingDays: z.number().int().positive(),
});
export type ShopConfig = z.infer<typeof shopConfigSchema>;

export const publicShopInfoSchema = shopConfigSchema;
export type PublicShopInfo = z.infer<typeof publicShopInfoSchema>;
