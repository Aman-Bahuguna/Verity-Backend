import crypto from "node:crypto";
import { env } from "../config/env.js";
import { AppError } from "../utils/AppError.js";
import {
  CSRF_COOKIE_NAME,
  getCsrfCookieOptions,
  signCsrfNonce,
  verifyCsrfPair,
} from "../utils/cookies.js";

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

export function issueCsrfToken(req, res) {
  let nonce = req.cookies?.[CSRF_COOKIE_NAME];
  if (!nonce || typeof nonce !== "string" || nonce.length < 32) {
    nonce = crypto.randomBytes(24).toString("hex");
    res.cookie(CSRF_COOKIE_NAME, nonce, getCsrfCookieOptions());
  }
  const csrfToken = signCsrfNonce(nonce);
  return res.json({ csrfToken });
}

// Rule #14: Enforce Double-Submit CSRF token + Origin verification on all mutating requests
export function requireCsrf(req, _res, next) {
  if (SAFE_METHODS.has(req.method)) return next();

  const origin = req.headers.origin;
  if (origin && !env.clientOrigins.includes(origin)) {
    return next(new AppError("Untrusted request origin.", 403, "CSRF_ORIGIN_MISMATCH"));
  }

  const nonce = req.cookies?.[CSRF_COOKIE_NAME];
  const headerToken = req.headers["x-csrf-token"];

  if (!verifyCsrfPair(nonce, headerToken)) {
    return next(new AppError("Invalid or missing CSRF token.", 403, "CSRF_INVALID"));
  }

  return next();
}
