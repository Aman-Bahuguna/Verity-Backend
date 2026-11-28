import { Router } from "express";
import { requireAuth } from "../middleware/auth.js";
import { aiLimiter, uploadLimiter } from "../middleware/rateLimit.js";
import { singleStudyUpload } from "../middleware/upload.js";
import { validate } from "../middleware/validate.js";
import { idParamSchema } from "../validators/common.validators.js";
import { startStudyBodySchema } from "../validators/file.validators.js";
import {
  deleteFile,
  getFileById,
  listFiles,
  retryFile,
  uploadFile,
} from "../controllers/files.controller.js";
import { startStudy } from "../controllers/study.controller.js";

const router = Router();

router.use(requireAuth);

router.get("/", listFiles);
router.post("/", uploadLimiter, singleStudyUpload, uploadFile);
router.get("/:id", validate({ params: idParamSchema }), getFileById);
router.post("/:id/retry", uploadLimiter, validate({ params: idParamSchema }), retryFile);
router.delete("/:id", validate({ params: idParamSchema }), deleteFile);
router.post(
  "/:id/study",
  aiLimiter,
  validate({ params: idParamSchema, body: startStudyBodySchema }),
  startStudy
);

export default router;
