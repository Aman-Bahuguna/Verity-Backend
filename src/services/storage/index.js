import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { env } from "../../config/env.js";
import { AppError } from "../../utils/AppError.js";

const localRoot = path.resolve(env.STORAGE_LOCAL_ROOT);

function resolveSafePath(key) {
  if (!key || typeof key !== "string") {
    throw new AppError("Invalid storage key.", 400, "INVALID_STORAGE_KEY");
  }
  const normalized = key.replace(/\\/g, "/").replace(/^\/+/, "");
  const fullPath = path.resolve(localRoot, normalized);
  if (fullPath !== localRoot && !fullPath.startsWith(localRoot + path.sep)) {
    throw new AppError("Invalid storage key path.", 400, "INVALID_STORAGE_KEY");
  }
  return fullPath;
}

async function ensureParentDir(filePath) {
  await fs.mkdir(path.dirname(filePath), { recursive: true });
}

async function deleteKey(key) {
  if (!key) return;
  const fullPath = resolveSafePath(key);
  try {
    await fs.unlink(fullPath);
  } catch (err) {
    if (err.code !== "ENOENT") throw err;
  }
}

const localStorage = {
  async saveRaw(buffer, fileType) {
    const ext = String(fileType || "bin").replace(/[^a-z0-9]/gi, "").toLowerCase() || "bin";
    const key = `raw/${crypto.randomUUID()}.${ext}`;
    const fullPath = resolveSafePath(key);
    await ensureParentDir(fullPath);
    await fs.writeFile(fullPath, buffer);
    return key;
  },

  async readRaw(storedKey) {
    const fullPath = resolveSafePath(storedKey);
    return fs.readFile(fullPath);
  },

  async saveMarkdown(markdown) {
    const key = `markdown/${crypto.randomUUID()}.md`;
    const fullPath = resolveSafePath(key);
    await ensureParentDir(fullPath);
    await fs.writeFile(fullPath, String(markdown ?? ""), "utf8");
    return key;
  },

  async readMarkdown(markdownKey) {
    const fullPath = resolveSafePath(markdownKey);
    return fs.readFile(fullPath, "utf8");
  },

  async deletePair(storedKey, markdownKey) {
    await Promise.all([deleteKey(storedKey), deleteKey(markdownKey)]);
  },
};

if (env.STORAGE_DRIVER === "s3") {
  throw new Error("STORAGE_DRIVER=s3 is not implemented in this build; install an S3 client or use STORAGE_DRIVER=local.");
}

export const storage = localStorage;
