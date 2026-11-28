import { Router } from "express";
import { env } from "../config/env.js";
import authRoutes from "./auth.routes.js";
import filesRoutes from "./files.routes.js";
import studyRoutes from "./study.routes.js";
import chatsRoutes from "./chats.routes.js";
import adminRoutes from "./admin.routes.js";

const router = Router();

router.get("/health", (_req, res) => {
  res.json({
    status: "ok",
    service: "verity-backend",
    mode: env.ML_MOCK_MODE ? "markdown-local" : "ml-service",
  });
});

router.use("/auth", authRoutes);
router.use("/files", filesRoutes);
router.use("/", studyRoutes);
router.use("/chats", chatsRoutes);
router.use("/admin", adminRoutes);

export default router;
