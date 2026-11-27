import mongoose from "mongoose";

const messageSchema = new mongoose.Schema({
  sender: { type: String, enum: ["user", "assistant"], required: true },
  text: { type: String, required: true },
  sources: [
    {
      documentId: { type: mongoose.Schema.Types.ObjectId, ref: "Document" },
      documentTitle: { type: String },
      pageOrSlide: { type: Number },
      snippet: { type: String },
      similarityScore: { type: Number },
    },
  ],
  createdAt: { type: Date, default: Date.now },
});

const chatSchema = new mongoose.Schema(
  {
    userId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    title: { type: String, default: "New Conversation" },
    messages: [messageSchema],
  },
  { timestamps: true }
);

export default mongoose.model("Chat", chatSchema);
