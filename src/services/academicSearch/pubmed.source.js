import { decodeHtmlEntities, isAllowedHttpsUrl } from "./htmlCleaner.js";

const EUTILS_BASE = "https://eutils.ncbi.nlm.nih.gov/entrez/eutils";
const USER_AGENT = "VerityAcademicAssistant/1.0 (Universal Student Research Tool)";

// Queries NIH National Library of Medicine (PubMed) for Medicine, Biology, Psychology, Nursing & Chemistry
export async function searchPubMed(query, limit = 2) {
  const searchUrl =
    `${EUTILS_BASE}/esearch.fcgi?db=pubmed&retmode=json&sort=relevance` +
    `&retmax=${limit}&term=${encodeURIComponent(query)}`;

  const searchRes = await fetch(searchUrl, {
    headers: { "User-Agent": USER_AGENT, Accept: "application/json" },
    signal: AbortSignal.timeout(6500),
  });
  if (!searchRes.ok) return [];

  const searchData = await searchRes.json();
  const ids = searchData?.esearchresult?.idlist || [];
  if (ids.length === 0) return [];

  const fetchUrl =
    `${EUTILS_BASE}/efetch.fcgi?db=pubmed&retmode=xml&id=${encodeURIComponent(ids.join(","))}`;

  const xmlRes = await fetch(fetchUrl, {
    headers: { "User-Agent": USER_AGENT },
    signal: AbortSignal.timeout(6500),
  });
  if (!xmlRes.ok) return [];

  const xml = await xmlRes.text();
  const articles = [...xml.matchAll(/<PubmedArticle>([\s\S]*?)<\/PubmedArticle>/g)];

  return articles
    .map((match, idx) => {
      const block = match[1];
      const pmid = (block.match(/<PMID[^>]*>(\d+)<\/PMID>/)?.[1] || "").trim();
      const title = decodeHtmlEntities(
        (block.match(/<ArticleTitle>([\s\S]*?)<\/ArticleTitle>/)?.[1] || "")
          .replace(/<[^>]+>/g, "")
          .replace(/\s+/g, " ")
          .trim()
      );
      const abstractParts = [...block.matchAll(/<AbstractText[^>]*>([\s\S]*?)<\/AbstractText>/g)].map(
        (m) =>
          decodeHtmlEntities(m[1].replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim())
      );
      const abstract = abstractParts.join(" ").trim();
      const journal = decodeHtmlEntities(
        (block.match(/<Title>([\s\S]*?)<\/Title>/)?.[1] || "PubMed Indexed Journal").trim()
      );
      const year = block.match(/<PubDate>[\s\S]*?<Year>(\d{4})<\/Year>/)?.[1];
      const lastName = block.match(/<Author[^>]*>[\s\S]*?<LastName>([\s\S]*?)<\/LastName>/)?.[1];
      const url = pmid ? `https://pubmed.ncbi.nlm.nih.gov/${pmid}/` : null;

      if (!pmid || !title || abstract.length < 40 || !isAllowedHttpsUrl(url)) return null;

      return {
        sourceType: "pubmed",
        sourceLabel: "PubMed · NIH Medical & Life Sciences",
        title,
        url,
        author: lastName ? `${decodeHtmlEntities(lastName.trim())} et al. (${journal})` : journal,
        publishedYear: year ? Number(year) : null,
        reliabilityBadge: `NIH PubMed Indexed · PMID ${pmid}`,
        quote: abstract.length > 560 ? `${abstract.slice(0, 557)}...` : abstract,
        score: 0.94 - idx * 0.03,
      };
    })
    .filter(Boolean);
}
