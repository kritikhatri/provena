import { Router } from "express";
import bcrypt from "bcryptjs";
import { z } from "zod";
import { customAlphabet } from "nanoid";
import { prisma } from "../db.js";
import { createToken } from "../lib/tokens.js";
import { requireAuth } from "../middleware/requireAuth.js";

const router = Router();
const shortId = customAlphabet("abcdefghijkmnpqrstuvwxyz23456789", 4);

const signupSchema = z.object({
  name: z.string().trim().min(1, "Name is required"),
  email: z.string().trim().toLowerCase().email("Enter a valid email"),
  password: z.string().min(8, "Password must be at least 8 characters"),
  brandName: z.string().trim().min(2, "Brand name must be at least 2 characters"),
});

const loginSchema = z.object({
  email: z.string().trim().toLowerCase().email("Enter a valid email"),
  password: z.string().min(1, "Password is required"),
});

function validationError(res, error) {
  return res.status(400).json({
    error: "Invalid input",
    fields: error.issues.map((i) => ({ field: i.path.join("."), message: i.message })),
  });
}

function slugify(text) {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

// What we send to the frontend: never includes passwordHash
async function getProfile(userId) {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    include: {
      memberships: { include: { brand: true }, orderBy: { createdAt: "asc" } },
    },
  });
  if (!user) return null;

  return {
    id: user.id,
    name: user.name,
    email: user.email,
    brands: user.memberships.map((m) => ({
      id: m.brand.id,
      name: m.brand.name,
      slug: m.brand.slug,
      role: m.role,
    })),
  };
}

// POST /api/auth/signup
router.post("/signup", async (req, res) => {
  const parsed = signupSchema.safeParse(req.body);
  if (!parsed.success) return validationError(res, parsed.error);
  const { name, email, password, brandName } = parsed.data;

  const existing = await prisma.user.findUnique({ where: { email } });
  if (existing) {
    return res.status(409).json({ error: "An account with this email already exists" });
  }

  let slug = slugify(brandName) || "brand";
  if (await prisma.brand.findUnique({ where: { slug } })) {
    slug = `${slug}-${shortId()}`;
  }

  const passwordHash = await bcrypt.hash(password, 10);

  // User + brand + membership are created together, or not at all
  const user = await prisma.$transaction(async (tx) => {
    const newUser = await tx.user.create({ data: { name, email, passwordHash } });
    await tx.brand.create({
      data: {
        name: brandName,
        slug,
        memberships: { create: { userId: newUser.id, role: "OWNER" } },
      },
    });
    return newUser;
  });

  res.status(201).json({ token: createToken(user.id), user: await getProfile(user.id) });
});

// POST /api/auth/login
router.post("/login", async (req, res) => {
  const parsed = loginSchema.safeParse(req.body);
  if (!parsed.success) return validationError(res, parsed.error);
  const { email, password } = parsed.data;

  const user = await prisma.user.findUnique({ where: { email } });
  const passwordOk = user && (await bcrypt.compare(password, user.passwordHash));

  // Same message for wrong email OR wrong password
  if (!passwordOk) {
    return res.status(401).json({ error: "Invalid email or password" });
  }

  res.json({ token: createToken(user.id), user: await getProfile(user.id) });
});

// GET /api/auth/me
router.get("/me", requireAuth, async (req, res) => {
  const profile = await getProfile(req.userId);
  if (!profile) return res.status(401).json({ error: "Account not found" });
  res.json({ user: profile });
});

export default router;