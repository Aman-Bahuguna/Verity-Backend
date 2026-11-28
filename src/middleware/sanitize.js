import { AppError } from "../utils/AppError.js";

function sanitizeValue(value) {
  if (typeof value === "string") {
    // Strip null bytes and dangerous invisible control chars (preserve \t, \n, \r)
    return value.replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g, "");
  }
  if (Array.isArray(value)) {
    return value.map(sanitizeValue);
  }
  if (value && typeof value === "object") {
    const clean = {};
    for (const [key, val] of Object.entries(value)) {
      // Rule #9: Reject MongoDB operator injection ($gt, $ne, $where, dotted paths)
      if (key.startsWith("$") || key.includes(".")) {
        throw new AppError("Illegal operator key in request payload.", 400, "NOSQL_INJECTION_BLOCKED");
      }
      if (key === "__proto__" || key === "constructor" || key === "prototype") {
        continue;
      }
      clean[key] = sanitizeValue(val);
    }
    return clean;
  }
  return value;
}

export function sanitizeRequest(req, _res, next) {
  if (req.body && typeof req.body === "object") {
    req.body = sanitizeValue(req.body);
  }
  if (req.query && typeof req.query === "object") {
    req.query = sanitizeValue(req.query);
  }
  if (req.params && typeof req.params === "object") {
    req.params = sanitizeValue(req.params);
  }
  next();
}
