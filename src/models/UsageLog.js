import mongoose from "mongoose";

const usageLogSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
      index: true,
    },
    dateKey: { type: String, required: true, index: true }, // YYYY-MM-DD (UTC)
    uploadsCount: { type: Number, default: 0, min: 0 },
    queriesCount: { type: Number, default: 0, min: 0 },
    cardsGeneratedCount: { type: Number, default: 0, min: 0 },
    tokensSaved: { type: Number, default: 0, min: 0 },
  },
  { timestamps: true }
);

usageLogSchema.index({ userId: 1, dateKey: 1 }, { unique: true });

export default mongoose.model("UsageLog", usageLogSchema);
