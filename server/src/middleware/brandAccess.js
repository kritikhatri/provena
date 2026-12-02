import { prisma } from "../db.js";

// Checks the logged-in user belongs to the brand in the URL
export async function requireBrandAccess(req, res, next) {
  const membership = await prisma.membership.findUnique({
    where: {
      userId_brandId: { userId: req.userId, brandId: req.params.brandId },
    },
  });

  // 404, not 403: don't reveal that the brand exists
  if (!membership) {
    return res.status(404).json({ error: "Brand not found" });
  }

  req.brandId = membership.brandId;
  req.membership = membership;
  next();
}

// Use after requireBrandAccess, e.g. requireRole("OWNER", "ADMIN")
export function requireRole(...roles) {
  return (req, res, next) => {
    if (!roles.includes(req.membership.role)) {
      return res.status(403).json({ error: "You don't have permission to do this" });
    }
    next();
  };
}