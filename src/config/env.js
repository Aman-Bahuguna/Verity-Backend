import dotenv from "dotenv";
import { z } from "zod";

dotenv.config();

// Rule #2: Ensure no secret environment variable is exposed via public frontend prefixes
const FORBIDDEN_PUBLIC_PATTERNS = /(SECRET|PASSWORD|PRIVATE|MONGO|API_KEY|TOKEN)/i;
for (const key of Object.keys(process.env)) {
  if ((key.startsWith("VITE_") || key.startsWith("NEXT_PUBLIC_")) && FORBIDDEN_PUBLIC_PATTERNS.test(key)) {
    throw new Error(`Security violation: Secret env variable "${key}" uses a public browser prefix.`);
  }
}

const envSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  PORT: z.coerce.number().int().positive().default(5001),
  CLIENT_URL: z.string().min(1, "CLIENT_URL is required"),
  MONGO_URI: z.string().min(1, "MONGO_URI is required"),
  USE_MEMORY_DB: z
    .string()
    .optional()
    .transform((v) => v === "true"),
  JWT_SECRET: z.string().min(32, "JWT_SECRET must be at least 32 characters"),
  JWT_EXPIRES_IN: z.string().default("7d"),
  CSRF_SECRET: z.string().min(32, "CSRF_SECRET must be at least 32 characters"),
  ML_SERVICE_URL: z.string().url("ML_SERVICE_URL must be a valid URL"),
  ML_SERVICE_API_KEY: z.string().min(32, "ML_SERVICE_API_KEY must be at least 32 characters"),
  ML_MOCK_MODE: z
    .string()
    .optional()
    .transform((v) => v === "true"),
  DAILY_USER_QUERY_CAP: z.coerce.number().int().positive().default(50),
  DAILY_USER_UPLOAD_CAP: z.coerce.number().int().positive().default(10),
  GLOBAL_DAILY_LLM_CAP: z.coerce.number().int().positive().default(1000),
  STORAGE_DRIVER: z.enum(["local", "s3"]).default("local"),
  STORAGE_LOCAL_ROOT: z.string().default("./storage"),
  S3_BUCKET: z.string().optional(),
  S3_REGION: z.string().default("auto"),
  S3_ENDPOINT: z.string().optional(),
  S3_ACCESS_KEY_ID: z.string().optional(),
  S3_SECRET_ACCESS_KEY: z.string().optional(),
});

const parsed = envSchema.safeParse(process.env);
if (!parsed.success) {
  const issues = parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ");
  throw new Error(`Invalid environment configuration: ${issues}`);
}

export const env = {
  ...parsed.data,
  isProd: parsed.data.NODE_ENV === "production",
  clientOrigins: parsed.data.CLIENT_URL.split(",").map((u) => u.trim()).filter(Boolean),
};

// Rule #20: Production security audit check
export function validateProdEnv(cfg = env) {
  const errors = [];
  const placeholderRegex = /(replace_with|your_jwt_secret|changeme|example|test_key)/i;

  if (placeholderRegex.test(cfg.JWT_SECRET)) errors.push("JWT_SECRET uses a placeholder/test value.");
  if (placeholderRegex.test(cfg.CSRF_SECRET)) errors.push("CSRF_SECRET uses a placeholder/test value.");
  if (placeholderRegex.test(cfg.ML_SERVICE_API_KEY)) errors.push("ML_SERVICE_API_KEY uses a placeholder/test value.");
  if (cfg.ML_MOCK_MODE) errors.push("ML_MOCK_MODE must be false in production.");
  if (cfg.USE_MEMORY_DB) errors.push("USE_MEMORY_DB must be false in production.");
  if (cfg.clientOrigins.some((o) => o === "*" || o.includes("localhost") || !o.startsWith("https://"))) {
    errors.push("CLIENT_URL in production must use explicit https:// origins (no '*' or localhost).");
  }
  if (cfg.STORAGE_DRIVER === "s3" && (!cfg.S3_BUCKET || !cfg.S3_ACCESS_KEY_ID || !cfg.S3_SECRET_ACCESS_KEY)) {
    errors.push("STORAGE_DRIVER=s3 requires S3_BUCKET, S3_ACCESS_KEY_ID, and S3_SECRET_ACCESS_KEY.");
  }

  if (errors.length > 0) {
    throw new Error(`Production configuration audit failed:\n- ${errors.join("\n- ")}`);
  }
  return true;
}

if (env.isProd) {
  validateProdEnv(env);
}
