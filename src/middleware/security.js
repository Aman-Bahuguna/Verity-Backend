import helmet from "helmet";
import cors from "cors";
import { env } from "../config/env.js";
import { AppError } from "../utils/AppError.js";

// Rule #16: Force HTTPS in production
export function enforceHttps(req, res, next) {
  if (!env.isProd) return next();
  const proto = req.headers["x-forwarded-proto"] || (req.secure ? "https" : "http");
  if (proto !== "https") {
    if (req.method === "GET" || req.method === "HEAD") {
      return res.redirect(301, `https://${req.headers.host}${req.originalUrl}`);
    }
    return next(new AppError("HTTPS is required.", 403, "HTTPS_REQUIRED"));
  }
  return next();
}

// Rule #17 & #8: Strict security headers (CSP, HSTS, X-Frame-Options, nosniff)
export const securityHeaders = helmet({
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'"],
      scriptSrc: ["'self'"],
      styleSrc: ["'self'", "'unsafe-inline'", "https://fonts.googleapis.com"],
      fontSrc: ["'self'", "https://fonts.gstatic.com"],
      imgSrc: ["'self'", "data:"],
      connectSrc: ["'self'", ...env.clientOrigins],
      frameAncestors: ["'none'"],
      objectSrc: ["'none'"],
      baseUri: ["'self'"],
    },
  },
  frameguard: { action: "deny" },
  hsts: { maxAge: 31536000, includeSubDomains: true, preload: true },
  referrerPolicy: { policy: "strict-origin-when-cross-origin" },
});

// Rule #15: Lock CORS strictly to trusted frontend origin(s), never wildcard '*'
export const corsMiddleware = cors({
  origin(origin, callback) {
    // Allow server-to-server / same-origin proxy requests without Origin header
    if (!origin) return callback(null, true);
    if (env.clientOrigins.includes(origin)) {
      return callback(null, true);
    }
    return callback(new AppError("Origin not allowed by CORS policy.", 403, "CORS_FORBIDDEN"));
  },
  credentials: true,
  methods: ["GET", "POST", "PATCH", "DELETE", "OPTIONS"],
  allowedHeaders: ["Content-Type", "X-CSRF-Token"],
});
