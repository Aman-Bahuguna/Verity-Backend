export const PAGE_MARKER_PREFIX = "<!-- VERITY_PAGE:";

export function makePageMarker(pageNum) {
  return `<!-- VERITY_PAGE: ${pageNum} -->`;
}

export function normalizePageText(rawText) {
  return String(rawText || "")
    .replace(/\r\n?/g, "\n")
    // Rejoin words broken across line-wraps by hyphenation
    .replace(/([a-zA-Z])-\n([a-z])/g, "$1$2")
    // Strip standalone page-number lines ("Page 12 of 40" or bare digits)
    .replace(/^\s*(?:page\s+\d+(?:\s+of\s+\d+)?|\d{1,4})\s*$/gim, "")
    // Collapse horizontal spaces
    .replace(/[ \t]{2,}/g, " ")
    // Collapse excessive blank lines
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export function promoteImplicitHeadings(text) {
  return text
    .split("\n")
    .map((line) => {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith("#") || trimmed.startsWith("-") || trimmed.startsWith("|")) {
        return trimmed;
      }
      // Numbered academic headings like "1. Introduction" or "2.3 Stacks and Queues"
      if (/^(?:chapter\s+\d+[:.-]?\s+|unit\s+\d+[:.-]?\s+|\d+(?:\.\d+){0,2}\s+)[A-Z][^\n.!?]{2,72}$/i.test(trimmed)) {
        return `## ${trimmed}`;
      }
      // Short ALL-CAPS section titles
      if (trimmed.length >= 4 && trimmed.length <= 60 && /^[A-Z][A-Z0-9 &/:,-]+$/.test(trimmed)) {
        return `## ${trimmed}`;
      }
      return trimmed;
    })
    .join("\n");
}

export function stripRepeatedHeadersFooters(rawPages) {
  if (rawPages.length < 3) return rawPages;
  const firstLineCounts = new Map();
  const lastLineCounts = new Map();

  for (const page of rawPages) {
    const lines = String(page || "")
      .split("\n")
      .map((l) => l.trim())
      .filter(Boolean);
    if (lines.length > 2) {
      firstLineCounts.set(lines[0], (firstLineCounts.get(lines[0]) || 0) + 1);
      lastLineCounts.set(lines[lines.length - 1], (lastLineCounts.get(lines[lines.length - 1]) || 0) + 1);
    }
  }

  const threshold = Math.max(2, Math.floor(rawPages.length * 0.5));
  return rawPages.map((page) => {
    const lines = String(page || "").split("\n");
    const nonEmpty = lines.map((l) => l.trim()).filter(Boolean);
    if (nonEmpty.length <= 2) return page;
    const first = nonEmpty[0];
    const last = nonEmpty[nonEmpty.length - 1];
    return lines
      .filter((line) => {
        const t = line.trim();
        if (!t) return true;
        if (t === first && (firstLineCounts.get(first) || 0) >= threshold) return false;
        if (t === last && (lastLineCounts.get(last) || 0) >= threshold) return false;
        return true;
      })
      .join("\n");
  });
}

export function parsePageAnchoredMarkdown(markdown) {
  const regex = /<!--\s*VERITY_PAGE:\s*(\d+)\s*-->/g;
  const parts = String(markdown || "").split(regex);
  const pages = [];

  for (let i = 1; i < parts.length; i += 2) {
    const page = Number.parseInt(parts[i], 10) || Math.ceil(i / 2);
    const text = (parts[i + 1] || "").trim();
    if (!text) continue;
    const headings = text
      .split("\n")
      .filter((l) => /^#{1,4}\s+/.test(l))
      .map((l) => l.replace(/^#{1,4}\s+/, "").trim());
    pages.push({ page, text, headings });
  }

  if (pages.length === 0 && markdown.trim()) {
    pages.push({ page: 1, text: markdown.trim(), headings: [] });
  }
  return pages;
}
