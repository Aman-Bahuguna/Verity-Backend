import crypto from "node:crypto";
import { env } from "../config/env.js";

export const SESSION_COOKIE_NAME = "verity_session";
export const CSRF_COOKIE_NAME = "verity_csrf_nonce";

const SEVEN_DAYS_MS = 7 * 24 * 60 * 60 * 1000;

// Rule #18: HttpOnly, SameSite=None+Secure in production (cross-origin Vercel <-> Render), Lax in dev
export function getSessionCookieOptions() {
  return {
    httpOnly: true,
    secure: env.isProd,
    sameSite: env.isProd ? "none" : "lax",
    path: "/",
    maxAge: SEVEN_DAYS_MS,
  };
}

export function getCsrfCookieOptions() {
  return {
    httpOnly: true,
    secure: env.isProd,
    sameSite: env.isProd ? "none" : "lax",
    path: "/",
    maxAge: SEVEN_DAYS_MS,
  };
}

export function signCsrfNonce(nonce) {
  return crypto.createHmac("sha256", env.CSRF_SECRET).update(nonce).digest("hex");
}

export function verifyCsrfPair(nonce, headerToken) {
  if (!nonce || !headerToken || typeof nonce !== "string" || typeof headerToken !== "string") {
    return false;
  }
  const expected = signCsrfNonce(nonce);
  const expectedBuf = Buffer.from(expected, "utf8");
  const actualBuf = Buffer.from(headerToken, "utf8");
  if (expectedBuf.length !== actualBuf.length) return false;
  return crypto.timingSafeEqual(expectedBuf, actualBuf);
}
