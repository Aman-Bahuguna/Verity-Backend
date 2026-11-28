import File from "../models/File.js";
import Topic from "../models/Topic.js";
import Card from "../models/Card.js";
import { AppError } from "../utils/AppError.js";
import { storage } from "../services/storage/index.js";
import { mlClient } from "../services/mlClient.service.js";
import { checkAndConsumeQueryQuota } from "../services/quota.service.js";

async function ensureTopicCards(topic, file, user) {
  const existing = await Card.find({ topicId: topic._id, userId: user.id })
    .sort({ order: 1 })
    .lean();

  if (topic.cardsGenerated && existing.length > 0) {
    return existing;
  }

  // Rule #12: Consume quota ONLY when generating uncached cards for the first time
  await checkAndConsumeQueryQuota(user, "cardsGeneratedCount");

  const markdown = file.markdownKey ? await storage.readMarkdown(file.markdownKey) : "";
  const generated = await mlClient.generateCards({
    userId: user.id,
    fileId: String(file._id),
    topicName: topic.name,
    startPage: topic.startPage,
    endPage: topic.endPage,
    markdown,
  });

  await Card.deleteMany({ topicId: topic._id, userId: user.id });

  const toInsert = (generated.cards || []).map((c, idx) => ({
    topicId: topic._id,
    fileId: file._id,
    userId: user.id,
    order: idx + 1,
    question: String(c.question || "").trim(),
    answer: String(c.answer || "").trim(),
    keyPoints: Array.isArray(c.keyPoints) ? c.keyPoints.map((k) => String(k).trim()).filter(Boolean) : [],
    sourcePage: Math.max(1, Number(c.sourcePage) || topic.startPage),
    learned: false,
  }));

  const created = toInsert.length > 0 ? await Card.insertMany(toInsert) : [];

  topic.cardCount = created.length;
  topic.cardsGenerated = true;
  await topic.save();

  return created.map((doc) => doc.toObject());
}

export async function startStudy(req, res) {
  const { mode, topicId } = req.body;
  const file = await File.findOne({ _id: req.params.id, userId: req.user.id });
  if (!file) {
    throw new AppError("Study file not found.", 404, "FILE_NOT_FOUND");
  }
  if (file.status !== "ready") {
    throw new AppError(`File is currently '${file.status}' and not ready to study yet.`, 409, "FILE_NOT_READY");
  }

  let topic;
  if (mode === "beginning") {
    topic = await Topic.findOne({ fileId: file._id, userId: req.user.id }).sort({ order: 1 });
  } else {
    topic = await Topic.findOne({ _id: topicId, fileId: file._id, userId: req.user.id });
  }

  if (!topic) {
    throw new AppError("Topic not found for this study material.", 404, "TOPIC_NOT_FOUND");
  }

  const cards = await ensureTopicCards(topic, file, req.user);
  return res.json({
    mode,
    topic,
    cards,
  });
}

export async function getTopicCards(req, res) {
  const topic = await Topic.findOne({ _id: req.params.id, userId: req.user.id });
  if (!topic) {
    throw new AppError("Topic not found.", 404, "TOPIC_NOT_FOUND");
  }

  const file = await File.findOne({ _id: topic.fileId, userId: req.user.id });
  if (!file || file.status !== "ready") {
    throw new AppError("Parent study file is unavailable.", 404, "FILE_NOT_FOUND");
  }

  const cards = await ensureTopicCards(topic, file, req.user);
  return res.json({ topic, cards });
}

export async function toggleCardLearned(req, res) {
  // Rule #6: Ownership check on card mutation
  const card = await Card.findOneAndUpdate(
    { _id: req.params.id, userId: req.user.id },
    { learned: req.body.learned },
    { new: true }
  ).lean();

  if (!card) {
    throw new AppError("Study card not found.", 404, "CARD_NOT_FOUND");
  }

  const [topicTotal, topicLearned, fileTotal, fileLearned] = await Promise.all([
    Card.countDocuments({ topicId: card.topicId, userId: req.user.id }),
    Card.countDocuments({ topicId: card.topicId, userId: req.user.id, learned: true }),
    Card.countDocuments({ fileId: card.fileId, userId: req.user.id }),
    Card.countDocuments({ fileId: card.fileId, userId: req.user.id, learned: true }),
  ]);

  return res.json({
    card,
    topicProgress: {
      totalCards: topicTotal,
      learnedCards: topicLearned,
      progressPercent: topicTotal > 0 ? Math.round((topicLearned / topicTotal) * 100) : 0,
    },
    fileProgress: {
      totalCards: fileTotal,
      learnedCards: fileLearned,
      progressPercent: fileTotal > 0 ? Math.round((fileLearned / fileTotal) * 100) : 0,
    },
  });
}

export async function getTopicSummary(req, res) {
  const topic = await Topic.findOne({ _id: req.params.id, userId: req.user.id });
  if (!topic) {
    throw new AppError("Topic not found.", 404, "TOPIC_NOT_FOUND");
  }
  const file = await File.findOne({ _id: topic.fileId, userId: req.user.id }).lean();
  if (!file || file.status !== "ready") {
    throw new AppError("Parent study file is unavailable.", 404, "FILE_NOT_FOUND");
  }

  // Rule #12: Serve cached summary from MongoDB at 0 LLM cost
  if (topic.summaryCache) {
    return res.json({ topicId: topic._id, cached: true, ...topic.summaryCache });
  }

  await checkAndConsumeQueryQuota(req.user, "queriesCount");
  const markdown = file.markdownKey ? await storage.readMarkdown(file.markdownKey) : "";
  const summary = await mlClient.summarizeTopic({
    userId: req.user.id,
    fileId: String(file._id),
    topicName: topic.name,
    startPage: topic.startPage,
    endPage: topic.endPage,
    markdown,
  });

  topic.summaryCache = summary;
  await topic.save();
  return res.json({ topicId: topic._id, cached: false, ...summary });
}

export async function createTopicQuiz(req, res) {
  const { count = 5 } = req.body;
  const topic = await Topic.findOne({ _id: req.params.id, userId: req.user.id });
  if (!topic) {
    throw new AppError("Topic not found.", 404, "TOPIC_NOT_FOUND");
  }
  const file = await File.findOne({ _id: topic.fileId, userId: req.user.id }).lean();
  if (!file || file.status !== "ready") {
    throw new AppError("Parent study file is unavailable.", 404, "FILE_NOT_FOUND");
  }

  if (topic.quizCache?.questions?.length >= count) {
    return res.json({
      topicId: topic._id,
      cached: true,
      questions: topic.quizCache.questions.slice(0, count),
    });
  }

  await checkAndConsumeQueryQuota(req.user, "queriesCount");
  const markdown = file.markdownKey ? await storage.readMarkdown(file.markdownKey) : "";
  const quiz = await mlClient.generateQuiz({
    userId: req.user.id,
    fileId: String(file._id),
    topicName: topic.name,
    startPage: topic.startPage,
    endPage: topic.endPage,
    count,
    markdown,
  });

  topic.quizCache = quiz;
  await topic.save();
  return res.json({ topicId: topic._id, cached: false, questions: quiz.questions || [] });
}

export async function submitAnswerFeedback(req, res) {
  const { fileId, helpful } = req.body;
  const file = await File.findOne({ _id: fileId, userId: req.user.id }).lean();
  if (!file) {
    throw new AppError("Study file not found.", 404, "FILE_NOT_FOUND");
  }
  const result = await mlClient.recordFeedback({
    userId: req.user.id,
    fileId: String(file._id),
    helpful,
  });
  return res.json(result);
}
