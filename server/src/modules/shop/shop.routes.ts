import { Router, type Request, type Response } from "express";
import { ERROR_CODES, publicShopInfoSchema } from "@barbershop/shared";
import { pool } from "../../db/pool.js";
import { AppError } from "../../errors/app-error.js";
import { findShopConfig } from "./shop.repository.js";

export const shopRouter: Router = Router();

shopRouter.get(
  "/shop/info",
  async (_req: Request, res: Response): Promise<void> => {
    const shopConfig = await findShopConfig(pool);
    if (shopConfig === null) {
      throw new AppError(
        500,
        ERROR_CODES.INTERNAL_ERROR,
        "Shop configuration is missing",
      );
    }
    res.status(200).json({ data: publicShopInfoSchema.parse(shopConfig) });
  },
);
