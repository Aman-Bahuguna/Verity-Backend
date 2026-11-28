import mongoose from "mongoose";

const cardSchema = new mongoose.Schema(
  {
    topicId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Topic",
      required: true,
      index: true,
    },
    fileId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "File",
      required: true,
      index: true,
    },
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
      index: true,
    },
    order: { type: Number, default: 1 },
    question: { type: String, required: true, trim: true },
    answer: { type: String, required: true, trim: true },
    keyPoints: [{ type: String, trim: true }],
    sourcePage: { type: Number, required: true, min: 1 },
    learned: { type: Boolean, default: false },
  },
  { timestamps: true }
);

cardSchema.index({ topicId: 1, order: 1 });
cardSchema.index({ userId: 1, _id: 1 });

export default mongoose.model("Card", cardSchema);
