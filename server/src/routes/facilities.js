import { Router } from "express";
import { z } from "zod";
import { prisma } from "../db.js";
import { validationError } from "../lib/validation.js";
import { requireRole } from "../middleware/brandAccess.js";

const router = Router();

const facilitySchema = z.object({
  name: z.string().trim().min(1, "Name is required").max(120),
  country: z.string().trim().min(2, "Country is required"),
  city: z.string().trim().max(80).optional(),
  type: z.enum(["SPINNING", "WEAVING", "KNITTING", "DYEING", "SEWING", "FINISHING"]),
});

// Always scoped to the brand (IDOR protection)
function findFacility(req) {
  return prisma.facility.findFirst({
    where: { id: req.params.facilityId, brandId: req.brandId },
    include: { _count: { select: { batches: true } } },
  });
}

// GET /api/brands/:brandId/facilities
router.get("/", async (req, res) => {
  const facilities = await prisma.facility.findMany({
    where: { brandId: req.brandId },
    include: { _count: { select: { batches: true } } },
    orderBy: { name: "asc" },
  });
  res.json({ facilities });
});

// POST /api/brands/:brandId/facilities
router.post("/", async (req, res) => {
  const parsed = facilitySchema.safeParse(req.body);
  if (!parsed.success) return validationError(res, parsed.error);

  const facility = await prisma.facility.create({
    data: { ...parsed.data, brandId: req.brandId },
  });
  res.status(201).json({ facility });
});

// PATCH /api/brands/:brandId/facilities/:facilityId
router.patch("/:facilityId", async (req, res) => {
  const existing = await findFacility(req);
  if (!existing) return res.status(404).json({ error: "Facility not found" });

  const parsed = facilitySchema.partial().safeParse(req.body);
  if (!parsed.success) return validationError(res, parsed.error);

  const facility = await prisma.facility.update({
    where: { id: existing.id },
    data: parsed.data,
  });
  res.json({ facility });
});

// DELETE /api/brands/:brandId/facilities/:facilityId
router.delete("/:facilityId", requireRole("OWNER", "ADMIN"), async (req, res) => {
  const facility = await findFacility(req);
  if (!facility) return res.status(404).json({ error: "Facility not found" });

  // Passports point to this factory, so it can't disappear
  if (facility._count.batches > 0) {
    return res.status(409).json({
      error: `This facility is used by ${facility._count.batches} production batch(es), so it can't be deleted.`,
    });
  }

  await prisma.facility.delete({ where: { id: facility.id } });
  res.status(204).end();
});

export default router;