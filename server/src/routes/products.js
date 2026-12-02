import { Router } from "express";
import { z } from "zod";
import { prisma } from "../db.js";
import { validationError } from "../lib/validation.js";
import { requireRole } from "../middleware/brandAccess.js";

const router = Router();

// ---------- Validation ----------

const materialSchema = z.object({
  fibre: z.string().trim().min(1, "Fibre is required"),
  percentage: z.number().int().min(1).max(100),
});

const materialsSchema = z
  .array(materialSchema)
  .min(1, "Add at least one material")
  .refine(
    (list) => list.reduce((sum, m) => sum + m.percentage, 0) === 100,
    "Material percentages must add up to 100"
  )
  .refine(
    (list) => new Set(list.map((m) => m.fibre.toLowerCase())).size === list.length,
    "Each fibre can only be listed once"
  );

const productSchema = z.object({
  name: z.string().trim().min(1, "Name is required").max(120),
  sku: z.string().trim().min(1, "SKU is required").max(40),
  category: z.string().trim().min(1, "Category is required"),
  description: z.string().trim().max(1000).optional(),
  careInstructions: z.string().trim().max(500).optional(),
  imageUrl: z.string().url("Enter a valid URL").optional(),
  materials: materialsSchema,
});

// For editing: every field optional, same rules
const updateSchema = productSchema.partial();

// ---------- Helpers ----------

// ALWAYS look up by id AND brandId, which prevents cross-brand access (IDOR)
function findProduct(req) {
  return prisma.product.findFirst({
    where: { id: req.params.productId, brandId: req.brandId },
    include: {
      materials: { orderBy: { percentage: "desc" } },
      batches: {
        include: { facility: true, _count: { select: { items: true } } },
        orderBy: { productionDate: "desc" },
      },
    },
  });
}

function skuTaken(res) {
  return res.status(409).json({ error: "A product with this SKU already exists in this brand" });
}

// ---------- Routes ----------

// GET /api/brands/:brandId/products?status=DRAFT&q=shirt
router.get("/", async (req, res) => {
  const status = ["DRAFT", "PUBLISHED"].includes(req.query.status) ? req.query.status : undefined;
  const q = typeof req.query.q === "string" ? req.query.q.trim() : "";

  const products = await prisma.product.findMany({
    where: {
      brandId: req.brandId,
      ...(status && { status }),
      ...(q && {
        OR: [
          { name: { contains: q, mode: "insensitive" } },
          { sku: { contains: q, mode: "insensitive" } },
        ],
      }),
    },
    include: { materials: true, _count: { select: { batches: true } } },
    orderBy: { updatedAt: "desc" },
  });

  res.json({ products });
});

// POST /api/brands/:brandId/products
router.post("/", async (req, res) => {
  const parsed = productSchema.safeParse(req.body);
  if (!parsed.success) return validationError(res, parsed.error);
  const { materials, ...fields } = parsed.data;

  try {
    const product = await prisma.product.create({
      data: { ...fields, brandId: req.brandId, materials: { create: materials } },
      include: { materials: true },
    });
    res.status(201).json({ product });
  } catch (err) {
    if (err.code === "P2002") return skuTaken(res); // unique constraint failed
    throw err;
  }
});

// GET /api/brands/:brandId/products/:productId
router.get("/:productId", async (req, res) => {
  const product = await findProduct(req);
  if (!product) return res.status(404).json({ error: "Product not found" });
  res.json({ product });
});

// PATCH /api/brands/:brandId/products/:productId
router.patch("/:productId", async (req, res) => {
  const existing = await findProduct(req);
  if (!existing) return res.status(404).json({ error: "Product not found" });

  const parsed = updateSchema.safeParse(req.body);
  if (!parsed.success) return validationError(res, parsed.error);
  const { materials, ...fields } = parsed.data;

  try {
    // Replace materials and update fields together, or not at all
    const product = await prisma.$transaction(async (tx) => {
      if (materials) {
        await tx.productMaterial.deleteMany({ where: { productId: existing.id } });
        await tx.productMaterial.createMany({
          data: materials.map((m) => ({ ...m, productId: existing.id })),
        });
      }
      return tx.product.update({
        where: { id: existing.id },
        data: fields,
        include: { materials: true },
      });
    });
    res.json({ product });
  } catch (err) {
    if (err.code === "P2002") return skuTaken(res);
    throw err;
  }
});

// POST /api/brands/:brandId/products/:productId/publish
router.post("/:productId/publish", requireRole("OWNER", "ADMIN"), async (req, res) => {
  const product = await findProduct(req);
  if (!product) return res.status(404).json({ error: "Product not found" });

  // A passport must be complete before the public can see it
  const problems = [];
  const total = product.materials.reduce((sum, m) => sum + m.percentage, 0);
  if (total !== 100) problems.push("Materials must add up to 100%");
  if (!product.careInstructions) problems.push("Add care instructions");

  if (problems.length > 0) {
    return res.status(422).json({ error: "Passport is incomplete", problems });
  }

  const updated = await prisma.product.update({
    where: { id: product.id },
    data: { status: "PUBLISHED" },
  });
  res.json({ product: updated });
});

// POST /api/brands/:brandId/products/:productId/unpublish
router.post("/:productId/unpublish", requireRole("OWNER", "ADMIN"), async (req, res) => {
  const product = await findProduct(req);
  if (!product) return res.status(404).json({ error: "Product not found" });

  const updated = await prisma.product.update({
    where: { id: product.id },
    data: { status: "DRAFT" },
  });
  res.json({ product: updated });
});

// DELETE /api/brands/:brandId/products/:productId
router.delete("/:productId", requireRole("OWNER", "ADMIN"), async (req, res) => {
  const product = await findProduct(req);
  if (!product) return res.status(404).json({ error: "Product not found" });

  // Items with printed QR codes may exist, so never delete those
  if (product.batches.length > 0) {
    return res.status(409).json({
      error: "This product has production batches with QR codes. Unpublish it instead.",
    });
  }

  await prisma.product.delete({ where: { id: product.id } });
  res.status(204).end();
});

export default router;