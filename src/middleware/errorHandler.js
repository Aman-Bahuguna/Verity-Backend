import { env } from "../config/env.js";

export function notFoundHandler(_req, res) {
  res.status(404).json({
    error: "Requested API endpoint does not exist.",
    code: "NOT_FOUND",
  });
}

// Rule #19: Never leak stack traces, file paths, or DB internals in production
export function globalErrorHandler(err, _req, res, _next) {
  const statusCode = err.statusCode || 500;
  const isClientError = statusCode >= 400 && statusCode < 500;

  if (!env.isProd && statusCode >= 500) {
    console.error("[ServerError]", err);
  } else if (env.isProd && statusCode >= 500) {
    console.error("[ServerError]", err.message);
  }

  const safeMessage =
    env.isProd && !err.isOperational && !isClientError
      ? "Internal server error"
      : err.message || "Internal server error";

  const payload = {
    error: safeMessage,
    code: err.code || (isClientError ? "BAD_REQUEST" : "INTERNAL_ERROR"),
  };

  if (!env.isProd && err.details) {
    payload.details = err.details;
  }

  res.status(statusCode).json(payload);
}
