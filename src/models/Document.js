import mongoose from "mongoose";

const documentSchema = new mongoose.Schema(
  {
    title: { type: String, required: true, trim: true },
    filename: { type: String, required: true },
    fileType: { type: String, enum: ["pdf", "docx", "pptx"], required: true },
    sizeBytes: { type: Number, required: true },
    uploadedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    vectorCollectionId: { type: String, default: null },
    status: {
      type: String,
      enum: ["processing", "ready", "error"],
      default: "processing",
    },
    chunksCount: { type: Number, default: 0 },
    errorMessage: { type: String, default: null },
  },
  { timestamps: true }
);

export default mongoose.model("Document", documentSchema);
