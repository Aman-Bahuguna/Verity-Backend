import { env } from "../config/env.js";
import UsageLog from "../models/UsageLog.js";
import { AppError } from "../utils/AppError.js";

export function todayDateKey() {
  return new Date().toISOString().slice(0, 10);
}

export async function getTodayUsage(userId) {
  const dateKey = todayDateKey();
  const doc = await UsageLog.findOne({ userId, dateKey }).lean();
  return {
    dateKey,
    uploadsCount: doc?.uploadsCount || 0,
    queriesCount: doc?.queriesCount || 0,
    cardsGeneratedCount: doc?.cardsGeneratedCount || 0,
    tokensSaved: doc?.tokensSaved || 0,
  };
}

// Rule #12: Enforce per-user and global daily spend caps before invoking AI work
export async function checkAndConsumeUploadQuota(user, tokensSaved = 0) {
  const dateKey = todayDateKey();
  const current = await UsageLog.findOne({ userId: user.id, dateKey });
  if ((current?.uploadsCount || 0) >= env.DAILY_USER_UPLOAD_CAP && user.role !== "admin") {
    throw new AppError(
      `Daily upload cap reached (${env.DAILY_USER_UPLOAD_CAP} files/day).`,
      429,
      "DAILY_UPLOAD_CAP_REACHED"
    );
  }

  await UsageLog.findOneAndUpdate(
    { userId: user.id, dateKey },
    { $inc: { uploadsCount: 1, tokensSaved: Math.max(0, tokensSaved) } },
    { upsert: true, new: true }
  );
}

export async function checkAndConsumeQueryQuota(user, field = "queriesCount") {
  const dateKey = todayDateKey();

  // Global daily circuit breaker across all users
  const [globalAgg] = await UsageLog.aggregate([
    { $match: { dateKey } },
    {
      $group: {
        _id: null,
        total: { $sum: { $add: ["$queriesCount", "$cardsGeneratedCount"] } },
      },
    },
  ]);

  if ((globalAgg?.total || 0) >= env.GLOBAL_DAILY_LLM_CAP && user.role !== "admin") {
    throw new AppError(
      "System daily AI spend cap reached. Please try again tomorrow.",
      429,
      "GLOBAL_SPEND_CAP_REACHED"
    );
  }

  const userCap = user.dailyQueryLimit || env.DAILY_USER_QUERY_CAP;
  const current = await UsageLog.findOne({ userId: user.id, dateKey });
  if ((current?.queriesCount || 0) >= userCap && user.role !== "admin") {
    throw new AppError(
      `Daily study query quota reached (${userCap}/day).`,
      429,
      "USER_QUERY_CAP_REACHED"
    );
  }

  await UsageLog.findOneAndUpdate(
    { userId: user.id, dateKey },
    { $inc: { [field]: 1 } },
    { upsert: true, new: true }
  );
}
