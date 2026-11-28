import express from "express";
import cookieParser from "cookie-parser";
import "express-async-errors";
import { corsMiddleware, enforceHttps, securityHeaders } from "./middleware/security.js";
import { sanitizeRequest } from "./middleware/sanitize.js";
import { apiLimiter } from "./middleware/rateLimit.js";
import { requireCsrf } from "./middleware/csrf.js";
import { globalErrorHandler, notFoundHandler } from "./middleware/errorHandler.js";
import apiRouter from "./routes/index.js";

export function createApp() {
  const app = express();

  app.disable("x-powered-by");
  app.set("trust proxy", 1);

  app.use(enforceHttps);
  app.use(securityHeaders);
  app.use(corsMiddleware);
  app.use(cookieParser());
  app.use(express.json({ limit: "32kb" }));
  app.use(sanitizeRequest);

  app.use("/api", apiLimiter, requireCsrf, apiRouter);

  app.use(notFoundHandler);
  app.use(globalErrorHandler);

  return app;
}
