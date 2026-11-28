import mongoose from "mongoose";

const topicSchema = new mongoose.Schema(
  {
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
    name: { type: String, required: true, trim: true, maxlength: 180 },
    order: { type: Number, required: true, min: 1 },
    startPage: { type: Number, required: true, min: 1 },
    endPage: { type: Number, required: true, min: 1 },
    cardCount: { type: Number, default: 0, min: 0 },
    cardsGenerated: { type: Boolean, default: false },
    summaryCache: { type: mongoose.Schema.Types.Mixed, default: null },
    quizCache: { type: mongoose.Schema.Types.Mixed, default: null },
  },
  { timestamps: true }
);

topicSchema.index({ fileId: 1, order: 1 });
topicSchema.index({ userId: 1, _id: 1 });

export default mongoose.model("Topic", topicSchema);
