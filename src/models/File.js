import mongoose from "mongoose";

const fileSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
      index: true,
    },
    originalName: { type: String, required: true, trim: true, maxlength: 140 },
    storedKey: { type: String, required: true },
    markdownKey: { type: String, default: null },
    fileType: {
      type: String,
      enum: ["pdf", "docx", "pptx", "txt"],
      required: true,
    },
    sizeBytes: { type: Number, required: true, min: 1 },
    pageCount: { type: Number, default: 1, min: 1 },
    status: {
      type: String,
      enum: ["uploaded", "processing", "analyzing", "ready", "failed"],
      default: "uploaded",
    },
    subject: { type: String, default: null, trim: true },
    purpose: { type: String, default: null, trim: true },
    chunksCount: { type: Number, default: 0 },
    tokenStats: {
      rawChars: { type: Number, default: 0 },
      mdChars: { type: Number, default: 0 },
      estimatedTokens: { type: Number, default: 0 },
      savedPercent: { type: Number, default: 0 },
    },
    errorMessage: { type: String, default: null },
  },
  { timestamps: true }
);

fileSchema.index({ userId: 1, createdAt: -1 });
fileSchema.index({ userId: 1, _id: 1 });

export default mongoose.model("File", fileSchema);
