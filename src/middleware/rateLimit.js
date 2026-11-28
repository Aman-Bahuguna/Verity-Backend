import rateLimit from "express-rate-limit";

function jsonLimitHandler(message) {
  return (_req, res) => {
    res.status(429).json({
      error: message,
      code: "RATE_LIMITED",
    });
  };
}

// Rule #11: Tiered per-IP and per-user rate limiters
export const apiLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: 120,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  handler: jsonLimitHandler("Too many API requests. Please wait a moment and try again."),
});

export const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  handler: jsonLimitHandler("Too many authentication attempts. Please try again in 15 minutes."),
});

export const uploadLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  limit: 10,
  keyGenerator: (req) => req.user?.id || req.ip,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  handler: jsonLimitHandler("Hourly upload limit reached (10 files/hour)."),
});

export const aiLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: 20,
  keyGenerator: (req) => req.user?.id || req.ip,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  handler: jsonLimitHandler("Too many AI study/chat requests per minute. Slow down briefly."),
});
