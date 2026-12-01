import { env } from "../config/env.js";
import { AppError } from "../utils/AppError.js";
import { parsePageAnchoredMarkdown } from "./markdown/textCleaner.js";

const STOPWORDS = new Set([
  "the", "is", "are", "was", "were", "be", "been", "being", "a", "an", "and", "or",
  "but", "if", "then", "else", "when", "at", "by", "for", "with", "about", "against",
  "between", "into", "through", "during", "before", "after", "above", "below", "to",
  "from", "up", "down", "in", "out", "on", "off", "over", "under", "what", "why",
  "how", "which", "who", "whom", "this", "that", "these", "those", "explain", "tell",
  "me", "does", "do", "did", "can", "could", "would", "should", "of", "it", "its",
]);

function tokenize(text) {
  return String(text || "")
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter((w) => w.length > 2 && !STOPWORDS.has(w));
}

function splitIntoChunks(markdown) {
  const pages = parsePageAnchoredMarkdown(markdown);
  const chunks = [];
  let chunkIndex = 0;

  for (const { page, text } of pages) {
    const paragraphs = text
      .split(/\n{2,}/)
      .map((p) => p.trim())
      .filter(Boolean);

    let buffer = "";
    for (const para of paragraphs) {
      if ((buffer + "\n\n" + para).length > 750 && buffer.length >= 180) {
        chunks.push({ page, chunkIndex: chunkIndex++, text: buffer.trim() });
        const overlap = buffer.slice(-110);
        buffer = `${overlap}\n${para}`;
      } else {
        buffer = buffer ? `${buffer}\n\n${para}` : para;
      }
    }
    if (buffer.trim()) {
      chunks.push({ page, chunkIndex: chunkIndex++, text: buffer.trim() });
    }
  }
  return { pages, chunks };
}

async function callFastApi(path, method = "POST", body = undefined) {
  const res = await fetch(`${env.ML_SERVICE_URL}${path}`, {
    method,
    headers: {
      "Content-Type": "application/json",
      "X-Internal-API-Key": env.ML_SERVICE_API_KEY,
    },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(45000),
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => "");
    throw new AppError(
      `ML Service error (${res.status}): ${errText.slice(0, 180) || res.statusText}`,
      502,
      "ML_SERVICE_FAILURE"
    );
  }
  return res.json();
}

// Local deterministic .md RAG engine used ONLY when ML_MOCK_MODE=true in dev/test (blocked in prod)
const localMarkdownEngine = {
  ingest({ markdown }) {
    const { chunks } = splitIntoChunks(markdown);
    return { status: "ok", chunksCount: chunks.length };
  },

  analyze({ originalName, markdown }) {
    const { pages } = splitIntoChunks(markdown);
    const totalPages = Math.max(1, pages[pages.length - 1]?.page || pages.length);

    const cleanTitle = String(originalName || "Course Material")
      .replace(/\.[^.]+$/, "")
      .replace(/[_-]+/g, " ")
      .trim();

    const firstHeading = pages.flatMap((p) => p.headings)[0];
    const subject = firstHeading && firstHeading.length <= 65 ? firstHeading : cleanTitle;

    const firstBodySentences = pages[0]?.text
      ?.replace(/^#{1,4}\s+.*$/gm, "")
      .replace(/\s+/g, " ")
      .trim()
      .split(/(?<=[.!?])\s+/)
      .filter((s) => s.length > 25)
      .slice(0, 2)
      .join(" ");

    const purpose =
      firstBodySentences?.slice(0, 220) ||
      `Covers core concepts, definitions, and structured notes from ${cleanTitle}.`;

    const headingEntries = [];
    for (const p of pages) {
      for (const h of p.headings) {
        if (h.length >= 3 && h.length <= 90 && !headingEntries.some((e) => e.name.toLowerCase() === h.toLowerCase())) {
          headingEntries.push({ name: h, page: p.page });
        }
      }
    }

    let topics = [];
    if (headingEntries.length >= 2) {
      const capped = headingEntries.slice(0, 8);
      topics = capped.map((entry, idx) => {
        const nextStart = capped[idx + 1]?.page;
        const endPage = nextStart ? Math.max(entry.page, nextStart - 1) : totalPages;
        return { name: entry.name, startPage: entry.page, endPage };
      });
    } else {
      const bucketCount = Math.min(4, totalPages);
      const span = Math.max(1, Math.ceil(totalPages / bucketCount));
      for (let i = 0; i < bucketCount; i++) {
        const startPage = i * span + 1;
        const endPage = Math.min(totalPages, (i + 1) * span);
        if (startPage <= totalPages) {
          topics.push({
            name: bucketCount === 1 ? `${subject} — Core Concepts` : `Part ${i + 1}: Pages ${startPage}–${endPage}`,
            startPage,
            endPage,
          });
        }
      }
    }

    return { subject, purpose, topics };
  },

  generateCards({ topicName, startPage, endPage, markdown }) {
    const pages = parsePageAnchoredMarkdown(markdown).filter(
      (p) => p.page >= startPage && p.page <= endPage
    );
    const activePages = pages.length > 0 ? pages : parsePageAnchoredMarkdown(markdown).slice(0, 3);

    const cards = [];
    for (const p of activePages) {
      const lines = p.text
        .split("\n")
        .map((l) => l.trim())
        .filter(Boolean);

      const statements = lines
        .filter((l) => !l.startsWith("#") && !l.startsWith("|---"))
        .map((l) => l.replace(/^[-*]\s+/, "").trim())
        .filter((l) => l.length >= 35);

      if (statements.length === 0) continue;

      const lead = statements[0];
      const keyPoints = statements.slice(0, 3).map((s) => (s.length > 120 ? `${s.slice(0, 117)}...` : s));
      const localHeading = p.headings[0] || topicName;

      cards.push({
        question:
          cards.length === 0
            ? `What is the main idea of ${localHeading}?`
            : `What key concepts are covered in ${localHeading} (page ${p.page})?`,
        answer: lead.length > 260 ? `${lead.slice(0, 257)}...` : lead,
        keyPoints,
        sourcePage: p.page,
      });

      if (cards.length >= 6) break;
    }

    if (cards.length === 0) {
      cards.push({
        question: `What does your material cover under ${topicName}?`,
        answer: `Review pages ${startPage} to ${endPage} for the foundational notes on ${topicName}.`,
        keyPoints: [`Source pages ${startPage}–${endPage}`],
        sourcePage: startPage,
      });
    }

    return { cards };
  },

  ask({ question, history = [], markdown, fileName }) {
    const { chunks } = splitIntoChunks(markdown);
    // Contextualize short follow-up questions ("why is that?") using recent user turn
    let effectiveQuery = question;
    if (tokenize(question).length <= 2 && history.length > 0) {
      const prevUser = [...history].reverse().find((m) => m.role === "user")?.text || "";
      effectiveQuery = `${prevUser} ${question}`;
    }

    const qTokens = tokenize(effectiveQuery);
    if (qTokens.length === 0 || chunks.length === 0) {
      return {
        status: "no_match",
        answer: "I could not find this in your uploaded material.",
        citations: [],
      };
    }

    const scored = chunks
      .map((chunk) => {
        const cTokens = new Set(tokenize(chunk.text));
        let hits = 0;
        for (const qt of qTokens) {
          if (cTokens.has(qt)) hits += 1;
          else {
            for (const ct of cTokens) {
              if ((ct.length >= 4 && qt.startsWith(ct.slice(0, 4))) || (qt.length >= 4 && ct.startsWith(qt.slice(0, 4)))) {
                hits += 0.65;
                break;
              }
            }
          }
        }
        const score = hits / Math.sqrt(qTokens.length * Math.max(4, Math.min(25, cTokens.size)));
        return { ...chunk, hits, score: Number(score.toFixed(3)) };
      })
      .filter((c) => c.hits >= 1 && c.score >= 0.14)
      .sort((a, b) => b.score - a.score)
      .slice(0, 3);

    if (scored.length === 0) {
      return {
        status: "no_match",
        answer: "I could not find this in your uploaded material.",
        citations: [],
      };
    }

    const top = scored[0];
    const cleanExcerpt = top.text
      .replace(/^#{1,4}\s+/gm, "")
      .replace(/\s+/g, " ")
      .trim();
    const sentences = cleanExcerpt.split(/(?<=[.!?])\s+/).filter(Boolean);
    const concise = sentences.slice(0, 3).join(" ").slice(0, 420);

    return {
      status: "ok",
      answer: `${concise} [p.${top.page}]`,
      citations: scored.map((c) => ({
        fileName,
        page: c.page,
        quote: c.text.replace(/\s+/g, " ").trim().slice(0, 220),
        score: c.score,
      })),
    };
  },
};

export const mlClient = {
  async ingest({ userId, fileId, fileName, markdown }) {
    if (env.ML_MOCK_MODE) {
      return localMarkdownEngine.ingest({ markdown });
    }
    return callFastApi("/ingest", "POST", { userId, fileId, fileName, markdown });
  },

  async analyze({ userId, fileId, originalName, markdown }) {
    if (env.ML_MOCK_MODE) {
      return localMarkdownEngine.analyze({ originalName, markdown });
    }
    return callFastApi("/analyze", "POST", { userId, fileId, originalName, markdown });
  },

  async generateCards({ userId, fileId, topicName, startPage, endPage, markdown }) {
    if (env.ML_MOCK_MODE) {
      return localMarkdownEngine.generateCards({ topicName, startPage, endPage, markdown });
    }
    return callFastApi("/cards", "POST", { userId, fileId, topicName, startPage, endPage });
  },

  async ask({ userId, fileId, fileName, question, history, markdown }) {
    if (env.ML_MOCK_MODE) {
      return localMarkdownEngine.ask({ question, history, markdown, fileName });
    }
    return callFastApi("/ask", "POST", { userId, fileId, fileName, question, history });
  },

  async deleteFileVectors({ userId, fileId }) {
    if (env.ML_MOCK_MODE) {
      return { status: "deleted" };
    }
    return callFastApi(`/files/${encodeURIComponent(fileId)}?userId=${encodeURIComponent(userId)}`, "DELETE");
  },

  async generateQuiz({ userId, fileId, topicName, startPage, endPage, count = 5, markdown = "" }) {
    if (env.ML_MOCK_MODE) {
      const { cards } = localMarkdownEngine.generateCards({ topicName, startPage, endPage, markdown });
      return {
        questions: cards.slice(0, count).map((c, idx) => ({
          question: c.question,
          options: [
            c.answer.slice(0, 160),
            "Unrelated external claim not present in uploaded notes.",
            "Discards all stored elements without ordering guarantees.",
            "Executes only via manual hardware interrupts.",
          ],
          correctIndex: 0,
          explanation: `${c.answer.slice(0, 180)} [p.${c.sourcePage}]`,
          difficulty: ["easy", "medium", "hard"][idx % 3],
          sourcePage: c.sourcePage,
        })),
      };
    }
    return callFastApi("/quiz", "POST", { userId, fileId, topicName, startPage, endPage, count });
  },

  async summarizeTopic({ userId, fileId, topicName, startPage, endPage, markdown = "" }) {
    if (env.ML_MOCK_MODE) {
      const { cards } = localMarkdownEngine.generateCards({ topicName, startPage, endPage, markdown });
      return {
        title: topicName || "Revision Cheat-Sheet",
        summary: cards.map((c) => `${c.answer} [p.${c.sourcePage}]`).slice(0, 2).join(" "),
        keyTakeaways: cards.map((c) => ({ point: c.answer.slice(0, 180), page: c.sourcePage })),
        glossary: [],
        studyStats: { wordCount: markdown.split(/\s+/).length, estimatedReadMinutes: 2, pageSpan: `${startPage}-${endPage}` },
      };
    }
    return callFastApi("/summarize", "POST", { userId, fileId, topicName, startPage, endPage });
  },

  async askMulti({ userId, fileIds, question, history = [] }) {
    return callFastApi("/ask/multi", "POST", { userId, fileIds, question, history });
  },

  async solveQuestionBank({ userId, questionFileId, supportFileIds = [], markdown, maxQuestions = 10 }) {
    return callFastApi("/question-bank", "POST", {
      userId,
      questionFileId,
      supportFileIds,
      markdown,
      maxQuestions,
    });
  },

  async evaluateFile({ userId, fileId, fileName, cases }) {
    return callFastApi("/evaluate", "POST", { userId, fileId, fileName, cases });
  },

  async recordFeedback({ userId, fileId, helpful }) {
    if (env.ML_MOCK_MODE) return { status: "recorded", helpful };
    return callFastApi("/feedback", "POST", { userId, fileId, helpful });
  },

  async getMetrics() {
    if (env.ML_MOCK_MODE) return { mode: "mock" };
    return callFastApi("/metrics", "GET");
  },

  async transcribeAudio({ userId, buffer, filename = "recording.webm", mimetype = "audio/webm", language }) {
    if (env.ML_MOCK_MODE) {
      return {
        text: "Explain the key principles from my uploaded study material.",
        provider: "mock",
      };
    }

    const form = new FormData();
    const blob = new Blob([buffer], { type: mimetype || "audio/webm" });
    form.append("file", blob, filename || "recording.webm");
    if (userId) form.append("userId", String(userId));
    if (language) form.append("language", String(language));

    const res = await fetch(`${env.ML_SERVICE_URL}/transcribe`, {
      method: "POST",
      headers: {
        "X-Internal-API-Key": env.ML_SERVICE_API_KEY,
      },
      body: form,
      signal: AbortSignal.timeout(45000),
    });

    if (!res.ok) {
      const errText = await res.text().catch(() => "");
      let parsedMsg = "";
      try {
        const parsed = JSON.parse(errText);
        parsedMsg = parsed?.error || parsed?.detail || "";
      } catch {
        parsedMsg = errText;
      }
      throw new AppError(
        parsedMsg || `ML Service transcription error (${res.status})`,
        res.status >= 400 && res.status < 600 ? res.status : 502,
        "ML_TRANSCRIBE_FAILURE"
      );
    }
    return res.json();
  },
};
