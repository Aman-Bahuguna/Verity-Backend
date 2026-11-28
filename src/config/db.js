import mongoose from "mongoose";
import { env } from "./env.js";

// Rule #9: Enforce parameterized filter sanitization across all Mongoose queries
mongoose.set("sanitizeFilter", true);
mongoose.set("strictQuery", true);

let memoryServer = null;

export async function connectDB() {
  try {
    const conn = await mongoose.connect(env.MONGO_URI, {
      serverSelectionTimeoutMS: env.isProd ? 10000 : 2500,
    });
    if (env.NODE_ENV !== "test") {
      console.log(`MongoDB connected: ${conn.connection.host}/${conn.connection.name}`);
    }
    return conn;
  } catch (err) {
    if (!env.isProd && env.USE_MEMORY_DB) {
      const path = await import("node:path");
      const { MongoMemoryServer } = await import("mongodb-memory-server");
      memoryServer = await MongoMemoryServer.create({
        binary: {
          downloadDir: path.resolve(process.cwd(), ".cache/mongodb-binaries"),
        },
      });
      const memUri = memoryServer.getUri("verity");
      const conn = await mongoose.connect(memUri);
      if (env.NODE_ENV !== "test") {
        console.log("MongoDB connected via local embedded MongoMemoryServer (dev fallback)");
      }
      return conn;
    }
    console.error("MongoDB connection failed:", err.message);
    process.exit(1);
  }
}

export async function disconnectDB() {
  await mongoose.disconnect();
  if (memoryServer) {
    await memoryServer.stop();
    memoryServer = null;
  }
}
