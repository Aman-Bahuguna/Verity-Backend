import mongoose from "mongoose";

const userSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 100 },
    email: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
      maxlength: 254,
    },
    passwordHash: { type: String, required: true, select: false },
    role: {
      type: String,
      enum: ["learner", "student", "admin"],
      default: "learner",
    },
    isActive: { type: Boolean, default: true },
    dailyQueryLimit: { type: Number, default: 50, min: 1, max: 5000 },
  },
  { timestamps: true }
);

export default mongoose.model("User", userSchema);
