import { Router } from "express";
import { requireAdmin, requireAuth } from "../middleware/auth.js";
import { validate } from "../middleware/validate.js";
import { idParamSchema } from "../validators/common.validators.js";
import { updateUserBodySchema } from "../validators/admin.validators.js";
import {
  getAdminOverview,
  listAdminUsers,
  updateAdminUser,
} from "../controllers/admin.controller.js";

const router = Router();

// Rule #4: Enforce both authentication and server-verified admin role on every admin route
router.use(requireAuth, requireAdmin);

router.get("/overview", getAdminOverview);
router.get("/users", listAdminUsers);
router.patch(
  "/users/:id",
  validate({ params: idParamSchema, body: updateUserBodySchema }),
  updateAdminUser
);

export default router;
