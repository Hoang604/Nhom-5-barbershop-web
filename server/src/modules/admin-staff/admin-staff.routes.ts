import { Router, type Request, type Response } from "express";
import {
  ERROR_CODES,
  adminBarberSchema,
  createBarberBodySchema,
  idParamSchema,
  updateBarberBodySchema,
} from "@barbershop/shared";
import { pool } from "../../db/pool.js";
import { AppError } from "../../errors/app-error.js";
import { requireAuth, requireRole } from "../../middleware/auth.js";
import { validate } from "../../middleware/validate.js";
import { hashPassword } from "../auth/password.js";
import {
  findBarberById,
  insertBarber,
  isDuplicateEntryError,
  listBarbers,
  updateBarber,
} from "./admin-staff.repository.js";

export const adminStaffRouter: Router = Router();

adminStaffRouter.get(
  "/admin/barbers",
  requireAuth,
  requireRole("ADMIN"),
  async (_req: Request, res: Response): Promise<void> => {
    const barbers = await listBarbers(pool);
    res.status(200).json({ data: barbers });
  },
);

adminStaffRouter.post(
  "/admin/barbers",
  requireAuth,
  requireRole("ADMIN"),
  validate({ body: createBarberBodySchema }),
  async (req: Request, res: Response): Promise<void> => {
    const body = createBarberBodySchema.parse(req.body);
    const passwordHash = await hashPassword(body.password);

    let insertedId: number;
    try {
      insertedId = await insertBarber(pool, {
        name: body.name,
        phoneNumber: body.phoneNumber,
        passwordHash,
      });
    } catch (error: unknown) {
      if (isDuplicateEntryError(error)) {
        throw new AppError(
          409,
          ERROR_CODES.PHONE_ALREADY_EXISTS,
          "Phone number is already registered",
        );
      }
      throw error;
    }

    const barber = await findBarberById(pool, insertedId);
    if (barber === null) {
      throw new AppError(
        500,
        ERROR_CODES.INTERNAL_ERROR,
        "Failed to load created barber",
      );
    }
    res.status(201).json({ data: adminBarberSchema.parse(barber) });
  },
);

adminStaffRouter.patch(
  "/admin/barbers/:id",
  requireAuth,
  requireRole("ADMIN"),
  validate({ params: idParamSchema, body: updateBarberBodySchema }),
  async (req: Request, res: Response): Promise<void> => {
    const { id } = idParamSchema.parse(req.params);
    const body = updateBarberBodySchema.parse(req.body);

    const existing = await findBarberById(pool, id);
    if (existing === null) {
      throw new AppError(404, ERROR_CODES.NOT_FOUND, "Barber not found");
    }

    await updateBarber(pool, id, {
      ...(body.name !== undefined ? { name: body.name } : {}),
      ...(body.isActive !== undefined ? { isActive: body.isActive } : {}),
    });

    const updated = await findBarberById(pool, id);
    if (updated === null) {
      throw new AppError(404, ERROR_CODES.NOT_FOUND, "Barber not found");
    }
    res.status(200).json({ data: adminBarberSchema.parse(updated) });
  },
);
