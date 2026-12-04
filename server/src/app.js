import express from "express";
import cors from "cors";
import helmet from "helmet";
import publicRoutes from "./routes/public.js";
import authRoutes from "./routes/auth.js";
import productRoutes from "./routes/products.js";
import facilityRoutes from "./routes/facilities.js";
import batchRoutes from "./routes/batches.js";
import { requireAuth } from "./middleware/requireAuth.js";
import { requireBrandAccess } from "./middleware/brandAccess.js";

export const app = express();

// 1. Middleware that applies to every request: must come FIRST
app.use(helmet());
app.use(cors({ origin: process.env.CLIENT_URL }));
app.use(express.json());

// 2. Routes
app.get("/api/health", (req, res) => {
  res.json({ ok: true });
});

app.use("/api/public", publicRoutes);
app.use("/api/auth", authRoutes);

app.use("/api/brands/:brandId/facilities", requireAuth, requireBrandAccess, facilityRoutes);
app.use("/api/brands/:brandId/products/:productId/batches", requireAuth, requireBrandAccess, batchRoutes);
app.use("/api/brands/:brandId/products", requireAuth, requireBrandAccess, productRoutes);

// 3. Fallbacks: must come LAST
app.use((req, res) => {
  res.status(404).json({ error: "Not found" });
});

app.use((err, req, res, next) => {
  console.error(err);
  res.status(500).json({ error: "Something went wrong" });
});