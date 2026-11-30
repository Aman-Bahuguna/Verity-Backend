import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import { env } from "../config/env.js";
import User from "../models/User.js";
import { AppError } from "../utils/AppError.js";
import { getSessionCookieOptions, SESSION_COOKIE_NAME } from "../utils/cookies.js";
import { getTodayUsage } from "../services/quota.service.js";

// Precomputed bcrypt hash used for constant-time comparison when an email does not exist
const DUMMY_BCRYPT_HASH = "$2a$12$R9h/cIPz0gi.URNNX3kh2OPST9/PgBkqquzi.Ss7KIUgO2t0jWMUW";

function issueSessionCookie(res, user) {
  const token = jwt.sign(
    { sub: user._id.toString(), role: user.role },
    env.JWT_SECRET,
    { algorithm: "HS256", expiresIn: env.JWT_EXPIRES_IN }
  );
  res.cookie(SESSION_COOKIE_NAME, token, getSessionCookieOptions());
}

function serializeUser(user) {
  return {
    id: user._id.toString(),
    name: user.name,
    email: user.email,
    role: user.role === "student" ? "learner" : user.role,
    dailyQueryLimit: user.dailyQueryLimit,
  };
}

export async function register(req, res) {
  const { name, email, password } = req.body;

  const existing = await User.findOne({ email }).lean();
  if (existing) {
    throw new AppError("An account with this email already exists.", 409, "EMAIL_EXISTS");
  }

  const passwordHash = await bcrypt.hash(password, 12);
  const bootstrapAdminEmail = process.env.ADMIN_BOOTSTRAP_EMAIL?.trim().toLowerCase();
  const role = bootstrapAdminEmail && email === bootstrapAdminEmail ? "admin" : "learner";

  const user = await User.create({
    name,
    email,
    passwordHash,
    role,
    dailyQueryLimit: env.DAILY_USER_QUERY_CAP,
  });

  issueSessionCookie(res, user);
  const usage = await getTodayUsage(user._id);

  return res.status(201).json({
    user: serializeUser(user),
    usage,
  });
}

export async function login(req, res) {
  const { email, password } = req.body;

  const user = await User.findOne({ email }).select("+passwordHash");
  const passwordMatches = await bcrypt.compare(
    password,
    user ? user.passwordHash : DUMMY_BCRYPT_HASH
  );

  if (!user || !passwordMatches) {
    throw new AppError("Invalid email or password.", 401, "INVALID_CREDENTIALS");
  }

  if (!user.isActive) {
    throw new AppError("This account has been suspended. Contact an administrator.", 403, "ACCOUNT_SUSPENDED");
  }

  issueSessionCookie(res, user);
  const usage = await getTodayUsage(user._id);

  return res.json({
    user: serializeUser(user),
    usage,
  });
}

export async function logout(_req, res) {
  res.clearCookie(SESSION_COOKIE_NAME, {
    httpOnly: true,
    secure: env.isProd,
    sameSite: env.isProd ? "none" : "lax",
    path: "/",
  });
  return res.json({ ok: true });
}

export async function me(req, res) {
  const usage = await getTodayUsage(req.user.id);
  return res.json({
    user: {
      ...req.user,
      role: req.user.role === "student" ? "learner" : req.user.role,
    },
    usage,
  });
}
