import { Router } from "express";
import { requireAuth } from "../middleware/auth.js";
import { aiLimiter } from "../middleware/rateLimit.js";
import { validate } from "../middleware/validate.js";
import { idParamSchema } from "../validators/common.validators.js";
import { patchCardBodySchema } from "../validators/study.validators.js";
import { getTopicCards, toggleCardLearned } from "../controllers/study.controller.js";

const router = Router();

router.use(requireAuth);

router.get("/topics/:id/cards", aiLimiter, validate({ params: idParamSchema }), getTopicCards);
router.patch(
  "/cards/:id",
  validate({ params: idParamSchema, body: patchCardBodySchema }),
  toggleCardLearned
);

export default router;
