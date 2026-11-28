import mongoose from "mongoose";

const citationSchema = new mongoose.Schema(
  {
    refNumber: { type: Number, min: 1 },
    sourceType: {
      type: String,
      enum: [
        "pubmed",
        "openalex",
        "stackexchange",
        "stackoverflow",
        "arxiv",
        "wikipedia",
        "uploaded_file",
      ],
      default: "uploaded_file",
    },
    sourceLabel: { type: String, trim: true }, // e.g. "Stack Overflow", "OpenAlex Peer-Reviewed", "Uploaded Notes"
    title: { type: String, trim: true },
    url: { type: String, trim: true, default: null },
    author: { type: String, trim: true, default: null },
    publishedYear: { type: Number, default: null },
    reliabilityBadge: { type: String, trim: true, default: null }, // e.g. "Accepted Answer · 142 votes"
    fileId: { type: mongoose.Schema.Types.ObjectId, ref: "File", default: null },
    fileName: { type: String, trim: true, default: null },
    page: { type: Number, min: 1, default: null },
    quote: { type: String, trim: true },
    score: { type: Number },
  },
  { _id: false }
);

const messageSchema = new mongoose.Schema({
  role: { type: String, enum: ["user", "assistant"], required: true },
  text: { type: String, required: true, trim: true },
  status: {
    type: String,
    enum: ["ok", "no_match", "error"],
    default: "ok",
  },
  sourceMode: {
    type: String,
    enum: ["hybrid", "web", "files"],
    default: "hybrid",
  },
  citations: [citationSchema],
  createdAt: { type: Date, default: Date.now },
});

const chatSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
      index: true,
    },
    fileId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "File",
      default: null,
      index: true,
    },
    sourceMode: {
      type: String,
      enum: ["hybrid", "web", "files"],
      default: "hybrid",
    },
    title: {
      type: String,
      default: "New Academic Inquiry",
      trim: true,
      maxlength: 160,
    },
    messages: [messageSchema],
  },
  { timestamps: true }
);

chatSchema.index({ userId: 1, updatedAt: -1 });
chatSchema.index({ userId: 1, fileId: 1, updatedAt: -1 });
chatSchema.index({ userId: 1, _id: 1 });

export default mongoose.model("Chat", chatSchema);
