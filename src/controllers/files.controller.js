import mongoose from "mongoose";
import File from "../models/File.js";
import Topic from "../models/Topic.js";
import Card from "../models/Card.js";
import Chat from "../models/Chat.js";
import { AppError } from "../utils/AppError.js";
import { verifyFileSignature } from "../utils/magicBytes.js";
import { storage } from "../services/storage/index.js";
import { checkAndConsumeUploadQuota } from "../services/quota.service.js";
import { checkAndConsumeQueryQuota } from "../services/quota.service.js";
import { runIngestionPipeline } from "../services/ingestion.service.js";
import { mlClient } from "../services/mlClient.service.js";

export async function uploadFile(req, res) {
  if (!req.file) {
    throw new AppError("Attach a PDF, DOCX, PPTX, or TXT file under field 'file'.", 400, "MISSING_FILE");
  }

  // Rule #13: Verify binary magic bytes & sanitize original filename
  const { cleanName, fileType } = await verifyFileSignature(req.file.buffer, req.file.originalname);

  // Rule #12: Enforce per-user daily upload quota
  await checkAndConsumeUploadQuota(req.user);

  const storedKey = await storage.saveRaw(req.file.buffer, fileType);
  const fileDoc = await File.create({
    userId: req.user.id,
    originalName: cleanName,
    storedKey,
    fileType,
    sizeBytes: req.file.size,
    status: "uploaded",
  });

  const rawBuffer = req.file.buffer;
  setImmediate(() => {
    runIngestionPipeline(fileDoc._id, req.user.id, rawBuffer).catch((err) => {
      console.error("[IngestionPipelineError]", err.message);
    });
  });

  return res.status(201).json({ file: fileDoc });
}

export async function listFiles(req, res) {
  const userObjId = new mongoose.Types.ObjectId(req.user.id);
  const files = await File.find({ userId: userObjId }).sort({ createdAt: -1 }).lean();

  const cardAgg = await Card.aggregate([
    { $match: { userId: userObjId } },
    {
      $group: {
        _id: "$fileId",
        totalCards: { $sum: 1 },
        learnedCards: { $sum: { $cond: ["$learned", 1, 0] } },
      },
    },
  ]);

  const topicAgg = await Topic.aggregate([
    { $match: { userId: userObjId } },
    { $group: { _id: "$fileId", topicCount: { $sum: 1 } } },
  ]);

  const cardMap = new Map(cardAgg.map((c) => [c._id.toString(), c]));
  const topicMap = new Map(topicAgg.map((t) => [t._id.toString(), t.topicCount]));

  const enriched = files.map((f) => {
    const stats = cardMap.get(f._id.toString()) || { totalCards: 0, learnedCards: 0 };
    const progressPercent =
      stats.totalCards > 0 ? Math.round((stats.learnedCards / stats.totalCards) * 100) : 0;
    return {
      ...f,
      topicCount: topicMap.get(f._id.toString()) || 0,
      totalCards: stats.totalCards,
      learnedCards: stats.learnedCards,
      progressPercent,
    };
  });

  return res.json({ files: enriched });
}

export async function getFileById(req, res) {
  const userObjId = new mongoose.Types.ObjectId(req.user.id);
  // Rule #6: Strict compound ownership filter prevents IDOR
  const file = await File.findOne({ _id: req.params.id, userId: userObjId }).lean();
  if (!file) {
    throw new AppError("Study file not found.", 404, "FILE_NOT_FOUND");
  }

  const topics = await Topic.find({ fileId: file._id, userId: userObjId })
    .sort({ order: 1 })
    .lean();

  const cardProgress = await Card.aggregate([
    { $match: { fileId: file._id, userId: userObjId } },
    {
      $group: {
        _id: "$topicId",
        totalCards: { $sum: 1 },
        learnedCards: { $sum: { $cond: ["$learned", 1, 0] } },
      },
    },
  ]);
  const progressMap = new Map(cardProgress.map((p) => [p._id.toString(), p]));

  let fileTotalCards = 0;
  let fileLearnedCards = 0;

  const enrichedTopics = topics.map((t) => {
    const p = progressMap.get(t._id.toString()) || { totalCards: t.cardCount || 0, learnedCards: 0 };
    fileTotalCards += p.totalCards;
    fileLearnedCards += p.learnedCards;
    return {
      ...t,
      totalCards: p.totalCards,
      learnedCards: p.learnedCards,
      progressPercent: p.totalCards > 0 ? Math.round((p.learnedCards / p.totalCards) * 100) : 0,
    };
  });

  return res.json({
    file: {
      ...file,
      totalCards: fileTotalCards,
      learnedCards: fileLearnedCards,
      progressPercent: fileTotalCards > 0 ? Math.round((fileLearnedCards / fileTotalCards) * 100) : 0,
    },
    topics: enrichedTopics,
  });
}

export async function retryFile(req, res) {
  const file = await File.findOne({ _id: req.params.id, userId: req.user.id });
  if (!file) {
    throw new AppError("Study file not found.", 404, "FILE_NOT_FOUND");
  }

  file.status = "processing";
  file.errorMessage = null;
  await file.save();

  setImmediate(() => {
    runIngestionPipeline(file._id, req.user.id).catch((err) => {
      console.error("[RetryIngestionError]", err.message);
    });
  });

  return res.status(202).json({ file });
}

export async function deleteFile(req, res) {
  // Rule #6: Verify ownership before deleting DB docs, storage files, or vectors
  const file = await File.findOne({ _id: req.params.id, userId: req.user.id });
  if (!file) {
    throw new AppError("Study file not found.", 404, "FILE_NOT_FOUND");
  }

  await Promise.all([
    Card.deleteMany({ fileId: file._id, userId: req.user.id }),
    Topic.deleteMany({ fileId: file._id, userId: req.user.id }),
    Chat.deleteMany({ fileId: file._id, userId: req.user.id }),
    storage.deletePair(file.storedKey, file.markdownKey),
    mlClient.deleteFileVectors({ userId: req.user.id, fileId: String(file._id) }).catch(() => {}),
  ]);

  await file.deleteOne();
  return res.json({ ok: true, deletedId: req.params.id });
}

export async function solveFileQuestionBank(req, res) {
  const { supportFileIds = [], maxQuestions = 10 } = req.body;
  const qFile = await File.findOne({ _id: req.params.id, userId: req.user.id }).lean();
  if (!qFile || qFile.status !== "ready") {
    throw new AppError("Question bank file not found or not ready.", 404, "FILE_NOT_FOUND");
  }

  // Rule #6: Verify caller owns every supporting file ID before querying ChromaDB
  const uniqueSupportIds = [...new Set(supportFileIds)];
  if (uniqueSupportIds.length > 0) {
    const checks = await Promise.all(
      uniqueSupportIds.map((fid) => File.exists({ _id: fid, userId: req.user.id, status: "ready" }))
    );
    if (checks.some((found) => !found)) {
      throw new AppError("One or more supporting study files were not found.", 404, "FILE_NOT_FOUND");
    }
  }

  await checkAndConsumeQueryQuota(req.user, "queriesCount");
  const markdown = qFile.markdownKey ? await storage.readMarkdown(qFile.markdownKey) : undefined;
  const solved = await mlClient.solveQuestionBank({
    userId: req.user.id,
    questionFileId: String(qFile._id),
    supportFileIds: uniqueSupportIds,
    markdown,
    maxQuestions,
  });
  return res.json(solved);
}

export async function evaluateFileRag(req, res) {
  const file = await File.findOne({ _id: req.params.id, userId: req.user.id }).lean();
  if (!file || file.status !== "ready") {
    throw new AppError("Study file not found or not ready.", 404, "FILE_NOT_FOUND");
  }

  await checkAndConsumeQueryQuota(req.user, "queriesCount");
  const report = await mlClient.evaluateFile({
    userId: req.user.id,
    fileId: String(file._id),
    fileName: file.originalName,
    cases: req.body.cases,
  });
  return res.json(report);
}
