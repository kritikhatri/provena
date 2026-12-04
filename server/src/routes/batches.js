import { Router } from "express";
import { z } from "zod";
import { prisma } from "../db.js";
import { validationError } from "../lib/validation.js";
import { makePublicId } from "../lib/ids.js";

// mergeParams lets this router read :productId from the URL it's mounted on
const router = Router({ mergeParams: true });

const MAX_ITEMS_PER_BATCH = 1000;

const batchSchema = z.object({
  code: z.string().trim().min(1, "Batch code is required").max(40),
  facilityId: z.string().min(1, "Choose a facility"),
  productionDate: z.coerce
    .date()
    .refine((d) => d <= new Date(), "Production date can't be in the future"),
  quantity: z
    .number()
    .int()
    .min(1, "Quantity must be at least 1")
    .max(MAX_ITEMS_PER_BATCH, `Maximum ${MAX_ITEMS_PER_BATCH} items per batch`),
});

// Runs before every batch route: the product must belong to this brand
router.use(async (req, res, next) => {
  const product = await prisma.product.findFirst({
    where: { id: req.params.productId, brandId: req.brandId },
  });
  if (!product) return res.status(404).json({ error: "Product not found" });
  req.product = product;
  next();
});

// GET /api/brands/:brandId/products/:productId/batches
router.get("/", async (req, res) => {
  const batches = await prisma.batch.findMany({
    where: { productId: req.product.id },
    include: {
      facility: { select: { id: true, name: true, city: true, country: true, type: true } },
      _count: { select: { items: true } },
    },
    orderBy: { productionDate: "desc" },
  });
  res.json({ batches });
});

// POST /api/brands/:brandId/products/:productId/batches
router.post("/", async (req, res) => {
  const parsed = batchSchema.safeParse(req.body);
  if (!parsed.success) return validationError(res, parsed.error);
  const { code, facilityId, productionDate, quantity } = parsed.data;

  // The factory must belong to the SAME brand (IDOR protection)
  const facility = await prisma.facility.findFirst({
    where: { id: facilityId, brandId: req.brandId },
  });
  if (!facility) {
    return res.status(400).json({
      error: "Invalid input",
      fields: [{ field: "facilityId", message: "Facility not found in this brand" }],
    });
  }

  try {
    // Batch + all its items are created together, or not at all
    const batch = await prisma.$transaction(async (tx) => {
      const created = await tx.batch.create({
        data: { productId: req.product.id, facilityId, code, productionDate, quantity },
      });
      await tx.item.createMany({
        data: Array.from({ length: quantity }, () => ({
          batchId: created.id,
          publicId: makePublicId(),
        })),
      });
      return created;
    });

    res.status(201).json({ batch: { ...batch, itemCount: quantity } });
  } catch (err) {
    if (err.code === "P2002") {
      return res.status(409).json({ error: "This product already has a batch with that code" });
    }
    throw err;
  }
});

// GET /api/brands/:brandId/products/:productId/batches/:batchId/items?page=1&pageSize=50
router.get("/:batchId/items", async (req, res) => {
  const batch = await prisma.batch.findFirst({
    where: { id: req.params.batchId, productId: req.product.id },
  });
  if (!batch) return res.status(404).json({ error: "Batch not found" });

  const page = Math.max(1, parseInt(req.query.page) || 1);
  const pageSize = Math.min(200, Math.max(1, parseInt(req.query.pageSize) || 50));

  const [total, items] = await prisma.$transaction([
    prisma.item.count({ where: { batchId: batch.id } }),
    prisma.item.findMany({
      where: { batchId: batch.id },
      select: { publicId: true, createdAt: true },
      orderBy: { id: "asc" },
      skip: (page - 1) * pageSize,
      take: pageSize,
    }),
  ]);

  res.json({ batch: { id: batch.id, code: batch.code }, page, pageSize, total, items });
});

export default router;