import { env } from "../config/env.js";
import User from "../models/User.js";
import File from "../models/File.js";
import Card from "../models/Card.js";
import Chat from "../models/Chat.js";
import UsageLog from "../models/UsageLog.js";
import { todayDateKey } from "../services/quota.service.js";
import { AppError } from "../utils/AppError.js";

export async function getAdminOverview(_req, res) {
  const dateKey = todayDateKey();

  const [
    totalUsers,
    activeUsers,
    adminCount,
    fileStatusAgg,
    tokenAgg,
    totalCards,
    totalChats,
    todayUsageAgg,
  ] = await Promise.all([
    User.countDocuments(),
    User.countDocuments({ isActive: true }),
    User.countDocuments({ role: "admin" }),
    File.aggregate([{ $group: { _id: "$status", count: { $sum: 1 } } }]),
    File.aggregate([
      {
        $group: {
          _id: null,
          rawChars: { $sum: "$tokenStats.rawChars" },
          mdChars: { $sum: "$tokenStats.mdChars" },
          totalBytes: { $sum: "$sizeBytes" },
        },
      },
    ]),
    Card.countDocuments(),
    Chat.countDocuments(),
    UsageLog.aggregate([
      { $match: { dateKey } },
      {
        $group: {
          _id: null,
          queriesToday: { $sum: "$queriesCount" },
          cardsToday: { $sum: "$cardsGeneratedCount" },
          uploadsToday: { $sum: "$uploadsCount" },
        },
      },
    ]),
  ]);

  const filesByStatus = { uploaded: 0, processing: 0, analyzing: 0, ready: 0, failed: 0 };
  let totalFiles = 0;
  for (const item of fileStatusAgg) {
    filesByStatus[item._id] = item.count;
    totalFiles += item.count;
  }

  const rawChars = tokenAgg[0]?.rawChars || 0;
  const mdChars = tokenAgg[0]?.mdChars || 0;
  const savedPercent = rawChars > 0 ? Math.max(0, Math.round(((rawChars - mdChars) / rawChars) * 100)) : 0;
  const today = todayUsageAgg[0] || { queriesToday: 0, cardsToday: 0, uploadsToday: 0 };

  return res.json({
    overview: {
      users: { total: totalUsers, active: activeUsers, admins: adminCount },
      files: { total: totalFiles, byStatus: filesByStatus, totalBytes: tokenAgg[0]?.totalBytes || 0 },
      study: { totalCards, totalChats },
      tokenOptimization: {
        rawChars,
        mdChars,
        estimatedTokensSaved: Math.max(0, Math.floor((rawChars - mdChars) / 4)),
        savedPercent,
      },
      quota: {
        dateKey,
        aiCallsToday: today.queriesToday + today.cardsToday,
        uploadsToday: today.uploadsToday,
        globalDailyCap: env.GLOBAL_DAILY_LLM_CAP,
        mlMode: env.ML_MOCK_MODE ? "local-markdown-engine" : "fastapi-rag-service",
      },
    },
  });
}

export async function listAdminUsers(_req, res) {
  const dateKey = todayDateKey();
  const [users, fileCounts, todayLogs] = await Promise.all([
    User.find()
      .select("_id name email role isActive dailyQueryLimit createdAt")
      .sort({ createdAt: -1 })
      .limit(200)
      .lean(),
    File.aggregate([{ $group: { _id: "$userId", count: { $sum: 1 } } }]),
    UsageLog.find({ dateKey }).lean(),
  ]);

  const fileMap = new Map(fileCounts.map((f) => [f._id.toString(), f.count]));
  const logMap = new Map(todayLogs.map((l) => [l.userId.toString(), l]));

  const enriched = users.map((u) => {
    const log = logMap.get(u._id.toString());
    return {
      id: u._id.toString(),
      name: u.name,
      email: u.email,
      role: u.role === "student" ? "learner" : u.role,
      isActive: u.isActive,
      dailyQueryLimit: u.dailyQueryLimit,
      filesCount: fileMap.get(u._id.toString()) || 0,
      queriesToday: log?.queriesCount || 0,
      uploadsToday: log?.uploadsCount || 0,
      createdAt: u.createdAt,
    };
  });

  return res.json({ users: enriched });
}

export async function updateAdminUser(req, res) {
  if (req.params.id === req.user.id) {
    if (req.body.isActive === false || req.body.role === "learner") {
      throw new AppError("You cannot demote or suspend your own active admin account.", 400, "SELF_LOCKOUT_BLOCKED");
    }
  }

  const updated = await User.findByIdAndUpdate(req.params.id, req.body, {
    new: true,
    runValidators: true,
  }).select("_id name email role isActive dailyQueryLimit createdAt");

  if (!updated) {
    throw new AppError("User not found.", 404, "USER_NOT_FOUND");
  }

  return res.json({
    user: {
      id: updated._id.toString(),
      name: updated.name,
      email: updated.email,
      role: updated.role,
      isActive: updated.isActive,
      dailyQueryLimit: updated.dailyQueryLimit,
      createdAt: updated.createdAt,
    },
  });
}
