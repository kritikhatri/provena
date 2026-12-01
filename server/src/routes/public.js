import { Router } from "express";
import { prisma } from "../db.js";

const router = Router();

// GET /api/public/passports/:publicId
router.get("/passports/:publicId", async (req, res) => {
  const item = await prisma.item.findUnique({
    where: { publicId: req.params.publicId },
    include: {
      batch: {
        include: {
          facility: true,
          product: {
            include: {
              brand: true,
              materials: { orderBy: { percentage: "desc" } },
            },
          },
        },
      },
    },
  });

  // Hide items that don't exist AND products that aren't published yet
  if (!item || item.batch.product.status !== "PUBLISHED") {
    return res.status(404).json({ error: "Passport not found" });
  }

  const { batch } = item;
  const { product, facility } = batch;

  res.json({
    publicId: item.publicId,
    product: {
      name: product.name,
      sku: product.sku,
      category: product.category,
      description: product.description,
      imageUrl: product.imageUrl,
      careInstructions: product.careInstructions,
    },
    brand: {
      name: product.brand.name,
      slug: product.brand.slug,
      country: product.brand.country,
      website: product.brand.website,
    },
    materials: product.materials.map((m) => ({
      fibre: m.fibre,
      percentage: m.percentage,
    })),
    production: {
      batchCode: batch.code,
      productionDate: batch.productionDate,
      facility: {
        name: facility.name,
        type: facility.type,
        city: facility.city,
        country: facility.country,
      },
    },
  });
});

export default router;