import { Router, type Request, type Response } from "express";
import {
  ERROR_CODES,
  createServiceBodySchema,
  idParamSchema,
  serviceSchema,
  updateServiceBodySchema,
  type Service,
} from "@barbershop/shared";
import { pool } from "../../db/pool.js";
import { AppError } from "../../errors/app-error.js";
import { requireAuth, requireRole } from "../../middleware/auth.js";
import { validate } from "../../middleware/validate.js";
import {
  findServiceById,
  insertService,
  listPublicBarbers,
  listServices,
  updateService,
} from "./catalog.repository.js";

function normalizeDescription(
  value: string | null | undefined,
): string | null {
  if (value === undefined || value === null || value.length === 0) {
    return null;
  }
  return value;
}

async function loadServiceOrThrow(serviceId: number): Promise<Service> {
  const service = await findServiceById(pool, serviceId);
  if (service === null) {
    throw new AppError(404, ERROR_CODES.NOT_FOUND, "Service not found");
  }
  return service;
}

export const catalogRouter: Router = Router();

catalogRouter.get(
  "/services",
  async (_req: Request, res: Response): Promise<void> => {
    const services = await listServices(pool, true);
    res.status(200).json({ data: services });
  },
);

catalogRouter.get(
  "/barbers",
  async (_req: Request, res: Response): Promise<void> => {
    const barbers = await listPublicBarbers(pool);
    res.status(200).json({ data: barbers });
  },
);

catalogRouter.get(
  "/admin/services",
  requireAuth,
  requireRole("ADMIN"),
  async (_req: Request, res: Response): Promise<void> => {
    const services = await listServices(pool, false);
    res.status(200).json({ data: services });
  },
);

catalogRouter.post(
  "/admin/services",
  requireAuth,
  requireRole("ADMIN"),
  validate({ body: createServiceBodySchema }),
  async (req: Request, res: Response): Promise<void> => {
    const body = createServiceBodySchema.parse(req.body);
    const insertedId = await insertService(pool, {
      name: body.name,
      description: normalizeDescription(body.description),
      price: body.price,
      durationMinutes: body.durationMinutes,
      isActive: body.isActive ?? true,
    });
    const service = await loadServiceOrThrow(insertedId);
    res.status(201).json({ data: serviceSchema.parse(service) });
  },
);

catalogRouter.patch(
  "/admin/services/:id",
  requireAuth,
  requireRole("ADMIN"),
  validate({ params: idParamSchema, body: updateServiceBodySchema }),
  async (req: Request, res: Response): Promise<void> => {
    const { id } = idParamSchema.parse(req.params);
    const body = updateServiceBodySchema.parse(req.body);

    const existing = await findServiceById(pool, id);
    if (existing === null) {
      throw new AppError(404, ERROR_CODES.NOT_FOUND, "Service not found");
    }

    await updateService(pool, id, {
      ...(body.name !== undefined ? { name: body.name } : {}),
      ...(body.description !== undefined
        ? { description: normalizeDescription(body.description) }
        : {}),
      ...(body.price !== undefined ? { price: body.price } : {}),
      ...(body.durationMinutes !== undefined
        ? { durationMinutes: body.durationMinutes }
        : {}),
      ...(body.isActive !== undefined ? { isActive: body.isActive } : {}),
    });

    const updated = await loadServiceOrThrow(id);
    res.status(200).json({ data: serviceSchema.parse(updated) });
  },
);
