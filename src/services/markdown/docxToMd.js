import JSZip from "jszip";
import { makePageMarker, normalizePageText } from "./textCleaner.js";

function decodeXmlEntities(str) {
  return str
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'");
}

function extractParagraphText(pXml) {
  const parts = [];
  const tokenRegex = /<w:t(?:\s[^>]*)?>([\s\S]*?)<\/w:t>|<w:tab\s*\/>|<w:br(?:\s[^>]*)?\/>/g;
  let match;
  while ((match = tokenRegex.exec(pXml)) !== null) {
    if (match[1] !== undefined) {
      parts.push(decodeXmlEntities(match[1]));
    } else if (match[0].includes("w:tab")) {
      parts.push(" ");
    } else {
      parts.push("\n");
    }
  }
  return parts.join("").trim();
}

export async function convertDocxToMarkdown(buffer) {
  const zip = await JSZip.loadAsync(buffer);
  const xml = await zip.file("word/document.xml").async("string");
  const rawChars = xml.length;

  const pages = [[]];
  let currentCharsOnPage = 0;

  // Match paragraphs and tables in document order
  const blockRegex = /<w:p[\s>][\s\S]*?<\/w:p>|<w:tbl[\s>][\s\S]*?<\/w:tbl>/g;
  let match;
  while ((match = blockRegex.exec(xml)) !== null) {
    const block = match[0];

    // Detect explicit Word page break
    if (/w:lastRenderedPageBreak|w:br[^>]*w:type="page"/i.test(block) && pages[pages.length - 1].length > 0) {
      pages.push([]);
      currentCharsOnPage = 0;
    }

    if (block.startsWith("<w:tbl")) {
      const rows = [...block.matchAll(/<w:tr[\s>][\s\S]*?<\/w:tr>/g)].map((tr) =>
        [...tr[0].matchAll(/<w:tc[\s>][\s\S]*?<\/w:tc>/g)].map((tc) =>
          extractParagraphText(tc[0]).replace(/\n+/g, " ").trim()
        )
      );
      if (rows.length > 0 && rows[0].length > 0) {
        const cols = rows[0].length;
        const tableLines = [
          `| ${rows[0].join(" | ")} |`,
          `| ${Array(cols).fill("---").join(" | ")} |`,
          ...rows.slice(1).map((r) => `| ${[...r, ...Array(cols).fill("")].slice(0, cols).join(" | ")} |`),
        ];
        const rendered = tableLines.join("\n");
        pages[pages.length - 1].push(rendered);
        currentCharsOnPage += rendered.length;
      }
      continue;
    }

    const text = extractParagraphText(block);
    if (!text) continue;

    const styleMatch = block.match(/<w:pStyle[^>]*w:val="([^"]+)"/i);
    const style = (styleMatch?.[1] || "").toLowerCase();
    const isList = /<w:numPr[\s>]/i.test(block) || style.includes("list");

    let line = text;
    if (style.includes("heading1") || style === "title") {
      line = `# ${text}`;
    } else if (style.includes("heading2") || style.includes("subtitle")) {
      line = `## ${text}`;
    } else if (style.includes("heading3")) {
      line = `### ${text}`;
    } else if (style.includes("heading4")) {
      line = `#### ${text}`;
    } else if (isList) {
      line = `- ${text}`;
    }

    pages[pages.length - 1].push(line);
    currentCharsOnPage += line.length;

    // Logical ~2,500-char page boundary when Word didn't save rendered page breaks
    if (currentCharsOnPage >= 2500) {
      pages.push([]);
      currentCharsOnPage = 0;
    }
  }

  const nonEmptyPages = pages.filter((p) => p.length > 0);
  const markdown = nonEmptyPages
    .map((lines, idx) => `${makePageMarker(idx + 1)}\n${normalizePageText(lines.join("\n\n"))}`)
    .join("\n\n")
    .trim();

  return {
    markdown,
    pageCount: Math.max(1, nonEmptyPages.length),
    rawChars,
  };
}
