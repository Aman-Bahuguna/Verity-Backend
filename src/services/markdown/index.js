import { AppError } from "../../utils/AppError.js";
import { convertPdfToMarkdown } from "./pdfToMd.js";
import { convertDocxToMarkdown } from "./docxToMd.js";
import { convertPptxToMarkdown } from "./pptxToMd.js";
import {
  makePageMarker,
  normalizePageText,
  parsePageAnchoredMarkdown,
  promoteImplicitHeadings,
} from "./textCleaner.js";

function convertTxtToMarkdown(buffer) {
  const raw = buffer.toString("utf8");
  const rawChars = raw.length;
  const normalized = promoteImplicitHeadings(normalizePageText(raw));
  const lines = normalized.split("\n");
  const pages = [];
  let bucket = [];
  let charCount = 0;

  for (const line of lines) {
    bucket.push(line);
    charCount += line.length;
    if (charCount >= 2500) {
      pages.push(bucket.join("\n").trim());
      bucket = [];
      charCount = 0;
    }
  }
  if (bucket.length > 0) pages.push(bucket.join("\n").trim());

  const nonEmpty = pages.filter(Boolean);
  const markdown = nonEmpty
    .map((content, i) => `${makePageMarker(i + 1)}\n${content}`)
    .join("\n\n");

  return {
    markdown,
    pageCount: Math.max(1, nonEmpty.length),
    rawChars,
  };
}

export async function convertBufferToMarkdown(buffer, fileType) {
  let result;
  if (fileType === "pdf") {
    result = await convertPdfToMarkdown(buffer);
  } else if (fileType === "docx") {
    result = await convertDocxToMarkdown(buffer);
  } else if (fileType === "pptx") {
    result = await convertPptxToMarkdown(buffer);
  } else if (fileType === "txt") {
    result = convertTxtToMarkdown(buffer);
  } else {
    throw new AppError(`Unsupported file type: ${fileType}`, 400, "UNSUPPORTED_FILE_TYPE");
  }

  const mdChars = result.markdown.length;
  if (mdChars < 20) {
    throw new AppError(
      "No readable text could be extracted from this file. Scanned image-only PDFs require OCR (planned for Phase 2+).",
      422,
      "UNREADABLE_SCANNED_DOCUMENT"
    );
  }

  const baselineRaw = Math.max(result.rawChars, buffer.length, mdChars);
  const savedPercent = Math.max(0, Math.min(98, Math.round(((baselineRaw - mdChars) / baselineRaw) * 100)));
  const pages = parsePageAnchoredMarkdown(result.markdown);

  return {
    markdown: result.markdown,
    pageCount: result.pageCount,
    pages,
    tokenStats: {
      rawChars: baselineRaw,
      mdChars,
      estimatedTokens: Math.ceil(mdChars / 4),
      savedPercent,
    },
  };
}
