import { Router } from "express";
import { issueCsrfToken } from "../middleware/csrf.js";
import { authLimiter } from "../middleware/rateLimit.js";
import { validate } from "../middleware/validate.js";
import { requireAuth } from "../middleware/auth.js";
import { loginBodySchema, registerBodySchema } from "../validators/auth.validators.js";
import { login, logout, me, register } from "../controllers/auth.controller.js";

const router = Router();

router.get("/csrf", issueCsrfToken);
router.post("/register", authLimiter, validate({ body: registerBodySchema }), register);
router.post("/login", authLimiter, validate({ body: loginBodySchema }), login);
router.post("/logout", requireAuth, logout);
router.get("/me", requireAuth, me);

export default router;
