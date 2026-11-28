import { extractText } from "unpdf";
import {
  makePageMarker,
  normalizePageText,
  promoteImplicitHeadings,
  stripRepeatedHeadersFooters,
} from "./textCleaner.js";

function fallbackAsciiPdfExtract(buffer) {
  const raw = buffer.toString("latin1");
  const pages = raw.split(/\/Type\s*\/Page\b/g).slice(1);
  const source = pages.length > 0 ? pages : [raw];
  return source.map((chunk) => {
    const matches = [...chunk.matchAll(/\(([^()\\]*(?:\\.[^()\\]*)*)\)\s*Tj/g)];
    return matches
      .map((m) => m[1].replace(/\\([nrt()])/g, (_, c) => (c === "n" ? "\n" : c)))
      .join(" ");
  });
}

export async function convertPdfToMarkdown(buffer) {
  let rawPages = [];
  try {
    const extracted = await extractText(new Uint8Array(buffer), { mergePages: false });
    rawPages = Array.isArray(extracted?.text) ? extracted.text : [String(extracted?.text || "")];
  } catch {
    rawPages = fallbackAsciiPdfExtract(buffer);
  }

  const rawChars = rawPages.reduce((acc, p) => acc + String(p || "").length, 0) || buffer.length;
  const deheadered = stripRepeatedHeadersFooters(rawPages);

  const mdBlocks = [];
  deheadered.forEach((pageContent, idx) => {
    const cleaned = promoteImplicitHeadings(normalizePageText(pageContent));
    if (cleaned) {
      mdBlocks.push(`${makePageMarker(idx + 1)}\n${cleaned}`);
    }
  });

  const markdown = mdBlocks.join("\n\n").trim();
  return {
    markdown,
    pageCount: Math.max(1, rawPages.length),
    rawChars,
  };
}
