import { Router } from "express";
import { requireAuth } from "../middleware/auth.js";
import { aiLimiter } from "../middleware/rateLimit.js";
import { validate } from "../middleware/validate.js";
import { idParamSchema } from "../validators/common.validators.js";
import {
  feedbackBodySchema,
  generateQuizBodySchema,
  patchCardBodySchema,
} from "../validators/study.validators.js";
import {
  createTopicQuiz,
  getTopicCards,
  getTopicSummary,
  submitAnswerFeedback,
  toggleCardLearned,
} from "../controllers/study.controller.js";

const router = Router();

router.use(requireAuth);

router.get("/topics/:id/cards", aiLimiter, validate({ params: idParamSchema }), getTopicCards);
router.get("/topics/:id/summary", aiLimiter, validate({ params: idParamSchema }), getTopicSummary);
router.post(
  "/topics/:id/quiz",
  aiLimiter,
  validate({ params: idParamSchema, body: generateQuizBodySchema }),
  createTopicQuiz
);
router.patch(
  "/cards/:id",
  validate({ params: idParamSchema, body: patchCardBodySchema }),
  toggleCardLearned
);
router.post("/feedback", validate({ body: feedbackBodySchema }), submitAnswerFeedback);

export default router;
