import {
  decodeHtmlEntities,
  isAllowedHttpsUrl,
  reconstructOpenAlexAbstract,
} from "./htmlCleaner.js";

const USER_AGENT = "VerityAcademicAssistant/1.0 (Educational RAG Research Tool)";

export async function searchOpenAlexPapers(query, limit = 2) {
  const url =
    `https://api.openalex.org/works?search=${encodeURIComponent(query)}` +
    `&per-page=${limit}&select=id,title,doi,publication_year,cited_by_count,primary_location,primary_topic,abstract_inverted_index,authorships`;

  const res = await fetch(url, {
    headers: { "User-Agent": USER_AGENT, Accept: "application/json" },
    signal: AbortSignal.timeout(6500),
  });
  if (!res.ok) return [];

  const data = await res.json();
  const works = data?.results || [];

  return works
    .map((w) => {
      const abstract = reconstructOpenAlexAbstract(w.abstract_inverted_index);
      const targetUrl = w.doi || w.primary_location?.landing_page_url || w.id;
      if (!w.title || !abstract || abstract.length < 40 || !isAllowedHttpsUrl(targetUrl)) {
        return null;
      }

      const firstAuthor = w.authorships?.[0]?.author?.display_name || "Academic Authors";
      const journal = w.primary_location?.source?.display_name;
      const fieldName = w.primary_topic?.field?.display_name || w.primary_topic?.display_name;
      const cited = w.cited_by_count || 0;

      return {
        sourceType: "openalex",
        sourceLabel: fieldName ? `Peer-Reviewed · ${fieldName}` : "OpenAlex Peer-Reviewed Journal",
        title: w.title,
        url: targetUrl,
        author: [
          w.authorships?.length > 1 ? `${firstAuthor} et al.` : firstAuthor,
          journal,
        ]
          .filter(Boolean)
          .join(" — "),
        publishedYear: w.publication_year || null,
        reliabilityBadge: `Peer-Reviewed · Cited by ${cited}`,
        quote: abstract.length > 560 ? `${abstract.slice(0, 557)}...` : abstract,
        score: 0.91 + Math.min(0.05, cited / 2000),
      };
    })
    .filter(Boolean);
}

export async function searchArxivPapers(query, limit = 1) {
  const url =
    `https://export.arxiv.org/api/query?search_query=all:${encodeURIComponent(query)}` +
    `&start=0&max_results=${limit}`;

  const res = await fetch(url, {
    headers: { "User-Agent": USER_AGENT },
    signal: AbortSignal.timeout(6500),
  });
  if (!res.ok) return [];

  const xml = await res.text();
  const entries = [...xml.matchAll(/<entry>([\s\S]*?)<\/entry>/g)];

  return entries
    .map((m) => {
      const entry = m[1];
      const title = decodeHtmlEntities(entry.match(/<title>([\s\S]*?)<\/title>/)?.[1] || "")
        .replace(/\s+/g, " ")
        .trim();
      const summary = decodeHtmlEntities(entry.match(/<summary>([\s\S]*?)<\/summary>/)?.[1] || "")
        .replace(/\s+/g, " ")
        .trim();
      const rawId = (entry.match(/<id>([\s\S]*?)<\/id>/)?.[1] || "").trim().replace(/^http:/, "https:");
      const author = decodeHtmlEntities(
        entry.match(/<author>\s*<name>([\s\S]*?)<\/name>/)?.[1] || "arXiv Researcher"
      ).trim();
      const published = entry.match(/<published>(\d{4})/)?.[1];

      if (!title || !summary || !isAllowedHttpsUrl(rawId)) return null;

      return {
        sourceType: "arxiv",
        sourceLabel: "arXiv Research Preprint",
        title,
        url: rawId,
        author,
        publishedYear: published ? Number(published) : null,
        reliabilityBadge: `Research Paper${published ? ` · ${published}` : ""}`,
        quote: summary.length > 540 ? `${summary.slice(0, 537)}...` : summary,
        score: 0.87,
      };
    })
    .filter(Boolean);
}
