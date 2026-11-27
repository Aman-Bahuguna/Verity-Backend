import express from "express";
import cors from "cors";
import "express-async-errors";
import dotenv from "dotenv";
import { connectDB } from "./config/db.js";

dotenv.config();

const app = express();

app.use(cors({ origin: process.env.CLIENT_URL || "http://localhost:5173" }));
app.use(express.json());

// Health check
app.get("/api/health", (_req, res) => res.json({ status: "ok" }));

// Routes (mounted as built)
// import authRouter from "./routes/auth.js";
// import docsRouter from "./routes/documents.js";
// import chatRouter from "./routes/chat.js";
// app.use("/api/auth", authRouter);
// app.use("/api/documents", docsRouter);
// app.use("/api/chat", chatRouter);

// Global error handler
app.use((err, _req, res, _next) => {
  console.error(err);
  res.status(err.statusCode || 500).json({ error: err.message || "Internal server error" });
});

const PORT = process.env.PORT || 5000;

await connectDB();
app.listen(PORT, () => console.log(`Server running on port ${PORT}`));

