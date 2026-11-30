import "dotenv/config";
import bcrypt from "bcryptjs";
import { customAlphabet } from "nanoid";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../generated/prisma/client";

const adapter = new PrismaPg({ connectionString: process.env.DATABASE_URL });
const prisma = new PrismaClient({ adapter });

// 10-character IDs for QR links, without look-alike characters (0/O, 1/l/I)
const makePublicId = customAlphabet(
  "23456789abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ",
  10
);
const ITEMS_PER_BATCH = 5; // real batches have hundreds; 5 is enough for a demo

const brands = [
  {
    name: "Linen Co.",
    slug: "linen-co",
    country: "India",
    website: "https://example.com/linen-co",
    facilities: [
      { key: "tirupur", name: "Tirupur Sewing Unit", country: "India", city: "Tirupur", type: "SEWING" },
    ],
    products: [
      {
        name: "White Linen Shirt",
        sku: "LC-SH-001",
        category: "Shirts",
        description: "Relaxed-fit shirt in breathable European flax linen.",
        care: "Machine wash cold. Line dry. Iron while damp.",
        status: "PUBLISHED",
        materials: [["Linen", 100]],
        batches: [{ code: "B2026-03", facility: "tirupur", date: "2026-03-10", quantity: 500 }],
      },
      {
        name: "Linen-Cotton Trousers",
        sku: "LC-TR-001",
        category: "Trousers",
        description: "Straight-leg trousers with an elasticated back waist.",
        care: "Machine wash cold. Do not tumble dry.",
        status: "PUBLISHED",
        materials: [["Linen", 55], ["Cotton", 45]],
        batches: [{ code: "B2026-04", facility: "tirupur", date: "2026-04-02", quantity: 300 }],
      },
    ],
  },
  {
    name: "Indigo Thread",
    slug: "indigo-thread",
    country: "India",
    website: "https://example.com/indigo-thread",
    facilities: [
      { key: "ahd-mill", name: "Ahmedabad Denim Mill", country: "India", city: "Ahmedabad", type: "WEAVING" },
      { key: "ahd-sew", name: "Ahmedabad Garment Unit", country: "India", city: "Ahmedabad", type: "SEWING" },
    ],
    products: [
      {
        name: "Classic Denim Jacket",
        sku: "IT-JK-001",
        category: "Jackets",
        description: "Rigid indigo denim jacket with a slight stretch.",
        care: "Wash inside out, cold. Wash rarely to keep the colour.",
        status: "PUBLISHED",
        materials: [["Cotton", 98], ["Elastane", 2]],
        batches: [
          { code: "B2026-01", facility: "ahd-sew", date: "2026-01-15", quantity: 400 },
          { code: "B2026-06", facility: "ahd-sew", date: "2026-06-20", quantity: 250 },
        ],
      },
      {
        name: "Straight Jeans",
        sku: "IT-JN-001",
        category: "Jeans",
        description: "Mid-rise straight jeans in organic cotton denim.",
        care: "Wash inside out, cold. Line dry.",
        status: "DRAFT",
        materials: [["Organic Cotton", 99], ["Elastane", 1]],
        batches: [],
      },
    ],
  },
  {
    name: "Ember Knits",
    slug: "ember-knits",
    country: "India",
    website: "https://example.com/ember-knits",
    facilities: [
      { key: "ludhiana", name: "Ludhiana Knitting Unit", country: "India", city: "Ludhiana", type: "KNITTING" },
    ],
    products: [
      {
        name: "Wool Blend Sweater",
        sku: "EK-SW-001",
        category: "Knitwear",
        description: "Crew-neck sweater in a soft wool and recycled polyester blend.",
        care: "Hand wash cold. Dry flat. Do not wring.",
        status: "PUBLISHED",
        materials: [["Wool", 80], ["Recycled Polyester", 20]],
        batches: [{ code: "B2026-09", facility: "ludhiana", date: "2026-09-05", quantity: 200 }],
      },
    ],
  },
];

// Prisma can't enforce this, so we check it ourselves
function checkMaterials(product) {
  const total = product.materials.reduce((sum, [, pct]) => sum + pct, 0);
  if (total !== 100) {
    throw new Error(`${product.sku}: materials add up to ${total}%, not 100%`);
  }
}

// Delete children first, so no foreign key blocks a delete
async function clearDatabase() {
  await prisma.item.deleteMany();
  await prisma.batch.deleteMany();
  await prisma.productMaterial.deleteMany();
  await prisma.product.deleteMany();
  await prisma.facility.deleteMany();
  await prisma.membership.deleteMany();
  await prisma.brand.deleteMany();
  await prisma.user.deleteMany();
}

async function main() {
  await clearDatabase();

  const passwordHash = await bcrypt.hash("demo1234", 10);
  const demoUser = await prisma.user.create({
    data: { email: "demo@provena.app", name: "Demo User", passwordHash },
  });

  const samplePassports = [];

  for (const b of brands) {
    const brand = await prisma.brand.create({
      data: {
        name: b.name,
        slug: b.slug,
        country: b.country,
        website: b.website,
        memberships: { create: { userId: demoUser.id, role: "OWNER" } },
      },
    });

    const facilityIds = {};
    for (const f of b.facilities) {
      const facility = await prisma.facility.create({
        data: { brandId: brand.id, name: f.name, country: f.country, city: f.city, type: f.type },
      });
      facilityIds[f.key] = facility.id;
    }

    for (const p of b.products) {
      checkMaterials(p);
      const product = await prisma.product.create({
        data: {
          brandId: brand.id,
          name: p.name,
          sku: p.sku,
          category: p.category,
          description: p.description,
          careInstructions: p.care,
          status: p.status,
          materials: {
            create: p.materials.map(([fibre, percentage]) => ({ fibre, percentage })),
          },
        },
      });

      for (const bt of p.batches) {
        const batch = await prisma.batch.create({
          data: {
            productId: product.id,
            facilityId: facilityIds[bt.facility],
            code: bt.code,
            productionDate: new Date(bt.date),
            quantity: bt.quantity,
          },
        });

        const items = Array.from({ length: ITEMS_PER_BATCH }, () => ({
          batchId: batch.id,
          publicId: makePublicId(),
        }));
        await prisma.item.createMany({ data: items });

        if (p.status === "PUBLISHED") {
          samplePassports.push(`${p.name} (${bt.code}) → /p/${items[0].publicId}`);
        }
      }
    }
  }

  console.log(`Seeded ${brands.length} brands.`);
  console.log("Demo login: demo@provena.app / demo1234");
  console.log("Sample passports:\n  " + samplePassports.join("\n  "));
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());