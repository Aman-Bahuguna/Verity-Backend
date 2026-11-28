import File from "../models/File.js";
import Topic from "../models/Topic.js";
import Card from "../models/Card.js";
import { convertBufferToMarkdown } from "./markdown/index.js";
import { storage } from "./storage/index.js";
import { mlClient } from "./mlClient.service.js";

export async function runIngestionPipeline(fileId, userId, rawBufferOverride = null) {
  const fileDoc = await File.findOne({ _id: fileId, userId });
  if (!fileDoc) return null;

  try {
    fileDoc.status = "processing";
    fileDoc.errorMessage = null;
    await fileDoc.save();

    const buffer = rawBufferOverride || (await storage.readRaw(fileDoc.storedKey));
    const converted = await convertBufferToMarkdown(buffer, fileDoc.fileType);

    if (fileDoc.markdownKey) {
      await storage.deletePair(null, fileDoc.markdownKey);
    }
    const markdownKey = await storage.saveMarkdown(converted.markdown);

    const ingestRes = await mlClient.ingest({
      userId: String(userId),
      fileId: String(fileDoc._id),
      fileName: fileDoc.originalName,
      markdown: converted.markdown,
    });

    fileDoc.markdownKey = markdownKey;
    fileDoc.pageCount = converted.pageCount;
    fileDoc.tokenStats = converted.tokenStats;
    fileDoc.chunksCount = ingestRes.chunksCount || 0;
    fileDoc.status = "analyzing";
    await fileDoc.save();

    const analysis = await mlClient.analyze({
      userId: String(userId),
      fileId: String(fileDoc._id),
      originalName: fileDoc.originalName,
      markdown: converted.markdown,
    });

    // Replace any stale topics/cards from previous failed retries
    await Card.deleteMany({ fileId: fileDoc._id, userId });
    await Topic.deleteMany({ fileId: fileDoc._id, userId });

    const topicDocs = (analysis.topics || []).map((t, index) => ({
      fileId: fileDoc._id,
      userId,
      name: String(t.name || `Topic ${index + 1}`).slice(0, 180),
      order: index + 1,
      startPage: Math.max(1, Number(t.startPage) || 1),
      endPage: Math.max(1, Number(t.endPage) || converted.pageCount),
      cardCount: 0,
      cardsGenerated: false,
    }));

    if (topicDocs.length > 0) {
      await Topic.insertMany(topicDocs);
    }

    fileDoc.subject = analysis.subject || fileDoc.originalName;
    fileDoc.purpose = analysis.purpose || "Structured study notes grounded in your uploaded material.";
    fileDoc.status = "ready";
    await fileDoc.save();

    return fileDoc;
  } catch (err) {
    fileDoc.status = "failed";
    fileDoc.errorMessage = err.isOperational
      ? err.message
      : "Document processing failed. You can retry processing at any time.";
    await fileDoc.save();
    return fileDoc;
  }
}
