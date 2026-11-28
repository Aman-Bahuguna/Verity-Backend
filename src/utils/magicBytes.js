import path from "node:path";
import JSZip from "jszip";
import { AppError } from "./AppError.js";

const ALLOWED_EXTENSIONS = new Set(["pdf", "docx", "pptx", "txt"]);

export function sanitizeFilename(rawName) {
  const base = path.basename(String(rawName || "document"))
    .replace(/[\x00-\x1f\x7f<>:"/\\|?*]/g, "")
    .replace(/\s+/g, " ")
    .trim();
  return (base || "document").slice(0, 120);
}

// Rule #13: Inspect real binary magic bytes & internal archive structure—never trust MIME header alone
export async function verifyFileSignature(buffer, originalName) {
  if (!Buffer.isBuffer(buffer) || buffer.length === 0) {
    throw new AppError("Uploaded file is empty.", 400, "EMPTY_FILE");
  }

  const cleanName = sanitizeFilename(originalName);
  const ext = path.extname(cleanName).toLowerCase().replace(/^\./, "");

  if (!ALLOWED_EXTENSIONS.has(ext)) {
    throw new AppError("Allowed file types are PDF, DOCX, PPTX, and TXT only.", 400, "UNSUPPORTED_FILE_TYPE");
  }

  if (ext === "pdf") {
    const header = buffer.subarray(0, 5).toString("ascii");
    if (header !== "%PDF-") {
      throw new AppError("Invalid PDF binary signature.", 400, "INVALID_FILE_SIGNATURE");
    }
    return { cleanName, fileType: "pdf" };
  }

  if (ext === "docx" || ext === "pptx") {
    const isZipHeader =
      buffer.length >= 4 &&
      buffer[0] === 0x50 &&
      buffer[1] === 0x4b &&
      buffer[2] === 0x03 &&
      buffer[3] === 0x04;

    if (!isZipHeader) {
      throw new AppError(`Invalid ${ext.toUpperCase()} archive signature.`, 400, "INVALID_FILE_SIGNATURE");
    }

    let zip;
    try {
      zip = await JSZip.loadAsync(buffer);
    } catch {
      throw new AppError(`Corrupted ${ext.toUpperCase()} archive.`, 400, "CORRUPTED_ARCHIVE");
    }

    if (!zip.file("[Content_Types].xml")) {
      throw new AppError("Missing OOXML [Content_Types].xml manifest.", 400, "INVALID_OOXML");
    }

    // Block macro-enabled Office documents disguised as .docx/.pptx
    const hasMacros = Object.keys(zip.files).some((name) => /vbaProject\.bin$/i.test(name));
    if (hasMacros) {
      throw new AppError("Macro-enabled Office files are prohibited.", 400, "MACROS_FORBIDDEN");
    }

    if (ext === "docx" && !zip.file("word/document.xml")) {
      throw new AppError("Invalid DOCX structure (missing word/document.xml).", 400, "INVALID_DOCX");
    }
    if (ext === "pptx" && !zip.file("ppt/presentation.xml")) {
      throw new AppError("Invalid PPTX structure (missing ppt/presentation.xml).", 400, "INVALID_PPTX");
    }

    return { cleanName, fileType: ext };
  }

  // .txt verification: reject binary null bytes or disguised HTML/SVG scripts
  if (buffer.includes(0x00)) {
    throw new AppError("Binary files cannot be uploaded as TXT.", 400, "INVALID_TXT");
  }
  const preview = buffer.subarray(0, 512).toString("utf8").trimStart();
  if (/^(<!doctype\s+html|<html|<script|<svg)/i.test(preview)) {
    throw new AppError("HTML, SVG, or script files disguised as TXT are forbidden.", 400, "DISGUISED_MARKUP");
  }

  return { cleanName, fileType: "txt" };
}
