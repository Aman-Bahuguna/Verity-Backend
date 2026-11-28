import { env, validateProdEnv } from "../src/config/env.js";

try {
  validateProdEnv(env);
  console.log("PASS: Production configuration audit passed.");
  process.exit(0);
} catch (err) {
  console.error("FAIL:", err.message);
  process.exit(1);
}
