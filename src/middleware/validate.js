import { AppError } from "../utils/AppError.js";

// Rule #7: Server-side Zod validation middleware for body, params, and query
export function validate(schemas = {}) {
  return (req, _res, next) => {
    try {
      if (schemas.params) {
        req.params = schemas.params.parse(req.params);
      }
      if (schemas.query) {
        req.query = schemas.query.parse(req.query);
      }
      if (schemas.body) {
        req.body = schemas.body.parse(req.body);
      }
      next();
    } catch (err) {
      if (err?.issues) {
        const message = err.issues.map((i) => `${i.path.join(".") || "input"}: ${i.message}`).join(", ");
        return next(new AppError(message, 400, "VALIDATION_ERROR", err.issues));
      }
      return next(err);
    }
  };
}
