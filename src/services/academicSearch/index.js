import { searchStackExchangeNetwork } from "./stackOverflow.source.js";
import { searchWikipedia } from "./wikipedia.source.js";
import { searchPubMed } from "./pubmed.source.js";
import { searchArxivPapers, searchOpenAlexPapers } from "./researchPapers.source.js";
import { synthesizeGroundedAcademicAnswer } from "./answerSynthesizer.js";

// 10-minute in-memory LRU cache so repeated academic queries cost 0 external calls & 0 extra tokens
const QUERY_CACHE = new Map();
const CACHE_TTL_MS = 10 * 60 * 1000;
const MAX_CACHE_ENTRIES = 200;

const BIOMED_PSYCH_REGEX =
  /\b(medical|medicine|clinical|disease|syndrome|patient|therapy|drug|pharmacology|anatomy|physiology|heart|brain|neuron|cell|dna|rna|gene|crispr|protein|enzyme|virus|bacteria|immune|cancer|diabetes|hormone|metabolism|psychology|cognitive|nursing|pathology|surgery|vaccine)\b/i;

const STEM_PREPRINT_REGEX =
  /\b(physics|quantum|relativity|math|theorem|calculus|matrix|eigen|statistics|probability|econometrics|neural|algorithm|complexity|thermodynamics|astrophysics)\b/i;

let testMockResolver = null;
export function setAcademicWebTestResolver(fn) {
  testMockResolver = fn;
}

function getCachedWebSources(key) {
  const entry = QUERY_CACHE.get(key);
  if (!entry) return null;
  if (Date.now() - entry.timestamp > CACHE_TTL_MS) {
    QUERY_CACHE.delete(key);
    return null;
  }
  return entry.sources;
}

function setCachedWebSources(key, sources) {
  if (QUERY_CACHE.size >= MAX_CACHE_ENTRIES) {
    const oldestKey = QUERY_CACHE.keys().next().value;
    QUERY_CACHE.delete(oldestKey);
  }
  QUERY_CACHE.set(key, { timestamp: Date.now(), sources });
}

export async function retrieveTrustedWebProofs(question) {
  const normalizedKey = String(question || "").trim().toLowerCase();
  if (!normalizedKey) return [];

  if (testMockResolver) {
    return testMockResolver(question);
  }

  const cached = getCachedWebSources(normalizedKey);
  if (cached) return cached;

  const tasks = [
    // Universal across all fields: Humanities, Law, Economics, Sciences, Medicine, Arts, Engineering
    searchOpenAlexPapers(question, 2),
    searchWikipedia(question, 2),
    searchStackExchangeNetwork(question, 2),
  ];

  if (BIOMED_PSYCH_REGEX.test(question)) {
    tasks.push(searchPubMed(question, 2));
  }
  if (STEM_PREPRINT_REGEX.test(question)) {
    tasks.push(searchArxivPapers(question, 1));
  }

  const settled = await Promise.allSettled(tasks);

  const merged = [];
  const seenUrls = new Set();

  for (const res of settled) {
    if (res.status !== "fulfilled" || !Array.isArray(res.value)) continue;
    for (const item of res.value) {
      if (!item?.url || seenUrls.has(item.url)) continue;
      seenUrls.add(item.url);
      merged.push(item);
    }
  }

  merged.sort((a, b) => (b.score || 0) - (a.score || 0));
  if (merged.length > 0) {
    setCachedWebSources(normalizedKey, merged);
  }
  return merged;
}

export { synthesizeGroundedAcademicAnswer };
