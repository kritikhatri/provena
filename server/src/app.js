import express from "express";
import cors from "cors";
import helmet from "helmet";
import publicRoutes from "./routes/public.js";
import authRoutes from "./routes/auth.js";
import productRoutes from "./routes/products.js";
import { requireAuth } from "./middleware/requireAuth.js";
import { requireBrandAccess } from "./middleware/brandAccess.js";
export const app = express();

app.use(helmet());
app.use(cors({ origin: process.env.CLIENT_URL }));
app.use(express.json());

app.get("/api/health", (req, res) => {
  res.json({ ok: true });
});

app.use("/api/public", publicRoutes);
app.use("/api/auth", authRoutes);
app.use("/api/brands/:brandId/products", requireAuth, requireBrandAccess, productRoutes);
// Any route that doesn't exist
app.use((req, res) => {
  res.status(404).json({ error: "Not found" });
});

// Any unexpected error
app.use((err, req, res, next) => {
  console.error(err);
  res.status(500).json({ error: "Something went wrong" });
});