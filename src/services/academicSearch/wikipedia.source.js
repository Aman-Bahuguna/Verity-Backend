import { decodeHtmlEntities, htmlToCompactMarkdown, isAllowedHttpsUrl } from "./htmlCleaner.js";

const USER_AGENT = "VerityAcademicAssistant/1.0 (Educational RAG Research Tool)";

export async function searchWikipedia(query, limit = 2) {
  const searchUrl =
    `https://en.wikipedia.org/w/api.php?action=query&list=search` +
    `&srsearch=${encodeURIComponent(query)}&utf8=1&format=json&srlimit=${limit}`;

  const res = await fetch(searchUrl, {
    headers: { "User-Agent": USER_AGENT, Accept: "application/json" },
    signal: AbortSignal.timeout(6000),
  });
  if (!res.ok) return [];

  const data = await res.json();
  const hits = data?.query?.search || [];
  if (hits.length === 0) return [];

  const summaries = await Promise.allSettled(
    hits.slice(0, limit).map(async (hit) => {
      const sumUrl = `https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(hit.title)}`;
      const sRes = await fetch(sumUrl, {
        headers: { "User-Agent": USER_AGENT, Accept: "application/json" },
        signal: AbortSignal.timeout(5000),
      });
      if (!sRes.ok) {
        return {
          title: hit.title,
          extract: htmlToCompactMarkdown(hit.snippet, 420),
          url: `https://en.wikipedia.org/wiki/${encodeURIComponent(hit.title.replace(/\s+/g, "_"))}`,
        };
      }
      const sum = await sRes.json();
      return {
        title: sum.title || hit.title,
        extract: String(sum.extract || htmlToCompactMarkdown(hit.snippet, 420)).slice(0, 560),
        url: sum.content_urls?.desktop?.page || `https://en.wikipedia.org/wiki/${encodeURIComponent(hit.title.replace(/\s+/g, "_"))}`,
      };
    })
  );

  return summaries
    .filter((r) => r.status === "fulfilled" && r.value?.extract && isAllowedHttpsUrl(r.value.url))
    .map((r, idx) => ({
      sourceType: "wikipedia",
      sourceLabel: "Wikipedia Academic Reference",
      title: decodeHtmlEntities(r.value.title),
      url: r.value.url,
      author: "Wikimedia Reference",
      publishedYear: null,
      reliabilityBadge: "Encyclopedic Reference",
      quote: r.value.extract,
      score: 0.85 - idx * 0.04,
    }));
}
