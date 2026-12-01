import Chat from "../models/Chat.js";
import File from "../models/File.js";
import { AppError } from "../utils/AppError.js";
import { storage } from "../services/storage/index.js";
import { mlClient } from "../services/mlClient.service.js";
import { checkAndConsumeQueryQuota } from "../services/quota.service.js";
import {
  retrieveTrustedWebProofs,
  synthesizeGroundedAcademicAnswer,
} from "../services/academicSearch/index.js";

export async function createChat(req, res) {
  const { fileId = null, sourceMode, title } = req.body;

  let file = null;
  if (fileId) {
    file = await File.findOne({ _id: fileId, userId: req.user.id }).lean();
    if (!file) {
      throw new AppError("Study file not found.", 404, "FILE_NOT_FOUND");
    }
    if (file.status !== "ready") {
      throw new AppError("Wait until file analysis completes before linking it to chat.", 409, "FILE_NOT_READY");
    }
  }

  const effectiveMode = sourceMode || (file ? "files" : "web");
  const defaultTitle = file
    ? `${file.subject || file.originalName} — Doubts`
    : "New Academic Inquiry";

  const chat = await Chat.create({
    userId: req.user.id,
    fileId: file ? file._id : null,
    sourceMode: effectiveMode,
    title: title || defaultTitle,
    messages: [],
  });

  return res.status(201).json({ chat });
}

export async function listChats(req, res) {
  const filter = { userId: req.user.id };
  if (req.query.fileId) {
    filter.fileId = req.query.fileId;
  } else if (req.query.scope === "general") {
    filter.fileId = null;
  } else if (req.query.scope === "file") {
    filter.fileId = { $ne: null };
  }

  const chats = await Chat.find(filter)
    .sort({ updatedAt: -1 })
    .limit(60)
    .lean();

  const summaries = chats.map((c) => {
    const last = c.messages?.[c.messages.length - 1] || null;
    return {
      _id: c._id,
      fileId: c.fileId,
      sourceMode: c.sourceMode || (c.fileId ? "files" : "web"),
      title: c.title,
      messageCount: c.messages?.length || 0,
      lastMessagePreview: last ? last.text.slice(0, 110) : null,
      updatedAt: c.updatedAt,
      createdAt: c.createdAt,
    };
  });

  return res.json({ chats: summaries });
}

export async function getChatById(req, res) {
  // Rule #6: Prevent reading another learner's chat history
  const chat = await Chat.findOne({ _id: req.params.id, userId: req.user.id }).lean();
  if (!chat) {
    throw new AppError("Conversation not found.", 404, "CHAT_NOT_FOUND");
  }
  return res.json({ chat });
}

export async function sendMessage(req, res) {
  const { question, sourceMode: overrideMode, fileId: overrideFileId } = req.body;
  const chat = await Chat.findOne({ _id: req.params.id, userId: req.user.id });
  if (!chat) {
    throw new AppError("Conversation not found.", 404, "CHAT_NOT_FOUND");
  }

  const targetFileId = overrideFileId !== undefined ? overrideFileId : chat.fileId;
  let file = null;
  if (targetFileId) {
    file = await File.findOne({ _id: targetFileId, userId: req.user.id }).lean();
    if (!file || file.status !== "ready") {
      throw new AppError("Selected study file is unavailable or still processing.", 404, "FILE_NOT_FOUND");
    }
  }

  const effectiveMode = overrideMode || chat.sourceMode || (file ? "files" : "web");
  if (effectiveMode === "files" && !file) {
    throw new AppError(
      "Select an uploaded study file or switch source scope to Reliable Academic Web.",
      400,
      "FILE_REQUIRED_FOR_MODE"
    );
  }

  // Rule #12: Enforce daily query spend cap
  await checkAndConsumeQueryQuota(req.user, "queriesCount");

  const history = chat.messages.slice(-6).map((m) => ({
    role: m.role,
    text: m.text,
  }));

  // Contextualize short follow-ups ("why does that happen?") with previous user question
  let searchQuestion = question;
  if (question.trim().split(/\s+/).length <= 4 && history.length > 0) {
    const prevUser = [...history].reverse().find((m) => m.role === "user")?.text;
    if (prevUser) searchQuestion = `${prevUser} — ${question}`;
  }

  let fileCitations = [];
  let fileDirectReply = null;

  if (file && (effectiveMode === "files" || effectiveMode === "hybrid")) {
    const markdown = file.markdownKey ? await storage.readMarkdown(file.markdownKey) : "";
    fileDirectReply = await mlClient.ask({
      userId: req.user.id,
      fileId: String(file._id),
      fileName: file.originalName,
      question,
      history,
      markdown,
    });

    if (fileDirectReply.status === "ok" && fileDirectReply.citations?.length > 0) {
      fileCitations = fileDirectReply.citations.map((c) => ({
        sourceType: "uploaded_file",
        sourceLabel: "Uploaded Course Material",
        title: file.subject || file.originalName,
        url: null,
        author: "Your Uploaded Notes",
        publishedYear: null,
        reliabilityBadge: `Verified Syllabus · Page ${c.page || 1}`,
        fileId: file._id,
        fileName: c.fileName || file.originalName,
        page: c.page || 1,
        quote: c.quote || "",
        score: (c.score || 0.8) + 0.15, // Prioritize user's own coursework in hybrid mode
      }));
    }
  }

  let finalReply;
  if (effectiveMode === "files") {
    finalReply = {
      status: fileDirectReply?.status === "ok" ? "ok" : "no_match",
      answer: fileDirectReply?.answer || "I could not find this in your uploaded material.",
      citations: fileCitations.map((c, idx) => ({ ...c, refNumber: idx + 1 })),
    };
  } else {
    const webProofs = await retrieveTrustedWebProofs(searchQuestion);
    const combinedSources = [...fileCitations, ...webProofs];
    finalReply = synthesizeGroundedAcademicAnswer(question, combinedSources);
  }

  const userMessage = {
    role: "user",
    text: question,
    status: "ok",
    sourceMode: effectiveMode,
    citations: [],
    createdAt: new Date(),
  };

  const assistantMessage = {
    role: "assistant",
    text: finalReply.answer,
    status: finalReply.status === "ok" ? "ok" : "no_match",
    sourceMode: effectiveMode,
    citations: finalReply.citations,
    createdAt: new Date(),
  };

  chat.sourceMode = effectiveMode;
  if (targetFileId) chat.fileId = targetFileId;
  if (
    chat.messages.length === 0 &&
    (chat.title.endsWith("— Doubts") || chat.title === "New Academic Inquiry")
  ) {
    chat.title = question.slice(0, 76);
  }

  chat.messages.push(userMessage, assistantMessage);
  await chat.save();

  const savedMessages = chat.messages.slice(-2);
  return res.status(201).json({
    chatId: chat._id,
    title: chat.title,
    sourceMode: chat.sourceMode,
    userMessage: savedMessages[0],
    assistantMessage: savedMessages[1],
  });
}

export async function deleteChat(req, res) {
  const deleted = await Chat.findOneAndDelete({ _id: req.params.id, userId: req.user.id });
  if (!deleted) {
    throw new AppError("Conversation not found.", 404, "CHAT_NOT_FOUND");
  }
  return res.json({ ok: true, deletedId: req.params.id });
}

export async function transcribeAudio(req, res) {
  if (!req.file || !req.file.buffer || req.file.size === 0) {
    throw new AppError("Audio recording is required.", 400, "AUDIO_REQUIRED");
  }

  const mime = (req.file.mimetype || "").toLowerCase();
  if (mime && !mime.startsWith("audio/") && mime !== "video/webm" && mime !== "application/octet-stream") {
    throw new AppError("Unsupported audio format.", 400, "INVALID_AUDIO_TYPE");
  }

  const language = typeof req.body?.language === "string" ? req.body.language.trim() : undefined;
  const result = await mlClient.transcribeAudio({
    userId: req.user.id,
    buffer: req.file.buffer,
    filename: req.file.originalname || "recording.webm",
    mimetype: req.file.mimetype || "audio/webm",
    language,
  });

  return res.json({
    text: String(result?.text || "").trim(),
    provider: result?.provider || "ml-service",
  });
}
