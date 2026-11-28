import jwt from "jsonwebtoken";
import { env } from "../config/env.js";
import User from "../models/User.js";
import { AppError } from "../utils/AppError.js";
import { SESSION_COOKIE_NAME } from "../utils/cookies.js";

// Rule #5: Require valid JWT session cookie on all private endpoints
export async function requireAuth(req, _res, next) {
  const token = req.cookies?.[SESSION_COOKIE_NAME];
  if (!token) {
    throw new AppError("Authentication required. Please sign in.", 401, "UNAUTHENTICATED");
  }

  let payload;
  try {
    payload = jwt.verify(token, env.JWT_SECRET, { algorithms: ["HS256"] });
  } catch {
    throw new AppError("Your session expired or is invalid. Please sign in again.", 401, "INVALID_TOKEN");
  }

  const user = await User.findById(payload.sub).select("_id name email role isActive dailyQueryLimit");
  if (!user || !user.isActive) {
    throw new AppError("Account unavailable or suspended.", 401, "ACCOUNT_INACTIVE");
  }

  req.user = {
    id: user._id.toString(),
    name: user.name,
    email: user.email,
    role: user.role,
    dailyQueryLimit: user.dailyQueryLimit,
  };
  next();
}

// Rule #4: Server-verified admin check—never trust client UI flags
export function requireAdmin(req, _res, next) {
  if (!req.user || req.user.role !== "admin") {
    throw new AppError("Admin privileges required.", 403, "FORBIDDEN_ADMIN_ONLY");
  }
  next();
}
