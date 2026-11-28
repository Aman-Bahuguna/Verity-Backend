import { decodeHtmlEntities, htmlToCompactMarkdown, isAllowedHttpsUrl } from "./htmlCleaner.js";

const STACK_API_BASE = "https://api.stackexchange.com/2.3";
const USER_AGENT = "VerityAcademicAssistant/1.0 (Educational RAG Research Tool)";

export async function searchStackOverflow(query, limit = 2) {
  const searchUrl =
    `${STACK_API_BASE}/search/advanced` +
    `?order=desc&sort=relevance&answers=1&pagesize=${limit}` +
    `&site=stackoverflow&q=${encodeURIComponent(query)}`;

  const qRes = await fetch(searchUrl, {
    headers: { "User-Agent": USER_AGENT, Accept: "application/json" },
    signal: AbortSignal.timeout(6500),
  });
  if (!qRes.ok) return [];

  const qData = await qRes.json();
  const questions = (qData.items || []).slice(0, limit);
  if (questions.length === 0) return [];

  const questionIds = questions.map((q) => q.question_id).join(";");
  const ansUrl =
    `${STACK_API_BASE}/questions/${questionIds}/answers` +
    `?order=desc&sort=votes&site=stackoverflow&pagesize=6&filter=withbody`;

  const ansRes = await fetch(ansUrl, {
    headers: { "User-Agent": USER_AGENT, Accept: "application/json" },
    signal: AbortSignal.timeout(6500),
  });

  const answersByQuestion = new Map();
  if (ansRes.ok) {
    const ansData = await ansRes.json();
    for (const ans of ansData.items || []) {
      const existing = answersByQuestion.get(ans.question_id);
      if (!existing || (ans.is_accepted && !existing.is_accepted) || ans.score > existing.score) {
        answersByQuestion.set(ans.question_id, ans);
      }
    }
  }

  return questions
    .map((q) => {
      const bestAns = answersByQuestion.get(q.question_id);
      const snippet = bestAns
        ? htmlToCompactMarkdown(bestAns.body, 580)
        : decodeHtmlEntities(q.title);
      const directUrl = bestAns
        ? `https://stackoverflow.com/a/${bestAns.answer_id}`
        : q.link;

      if (!isAllowedHttpsUrl(directUrl) || snippet.length < 25) return null;

      const votes = bestAns ? bestAns.score : q.score;
      const acceptedLabel = bestAns?.is_accepted ? "Accepted Solution" : "Community Verified";

      return {
        sourceType: "stackoverflow",
        sourceLabel: "Stack Overflow",
        title: decodeHtmlEntities(q.title),
        url: directUrl,
        author: decodeHtmlEntities(bestAns?.owner?.display_name || q.owner?.display_name || "Stack Overflow Contributor"),
        publishedYear: bestAns?.creation_date
          ? new Date(bestAns.creation_date * 1000).getUTCFullYear()
          : null,
        reliabilityBadge: `${acceptedLabel} · ${votes} votes`,
        quote: snippet,
        score: (bestAns?.is_accepted ? 0.96 : 0.86) + Math.min(0.03, Math.max(0, votes) / 1000),
      };
    })
    .filter(Boolean);
}
