import JSZip from "jszip";
import { makePageMarker, normalizePageText } from "./textCleaner.js";

function decodeXml(str) {
  return str
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'");
}

function extractTextRuns(xmlChunk) {
  return [...xmlChunk.matchAll(/<a:t>([\s\S]*?)<\/a:t>/g)]
    .map((m) => decodeXml(m[1]))
    .join("")
    .trim();
}

export async function convertPptxToMarkdown(buffer) {
  const zip = await JSZip.loadAsync(buffer);
  const slidePaths = Object.keys(zip.files)
    .filter((name) => /^ppt\/slides\/slide\d+\.xml$/i.test(name))
    .sort((a, b) => {
      const numA = Number.parseInt(a.match(/slide(\d+)\.xml/i)?.[1] || "0", 10);
      const numB = Number.parseInt(b.match(/slide(\d+)\.xml/i)?.[1] || "0", 10);
      return numA - numB;
    });

  let rawChars = 0;
  const slideBlocks = [];

  for (let i = 0; i < slidePaths.length; i++) {
    const xml = await zip.file(slidePaths[i]).async("string");
    rawChars += xml.length;
    const slideNum = i + 1;

    let title = "";
    const bullets = [];

    const shapes = [...xml.matchAll(/<p:sp[\s>][\s\S]*?<\/p:sp>/g)];
    for (const [spXml] of shapes) {
      const isTitle = /<p:ph[^>]*type="(?:title|ctrTitle)"/i.test(spXml);
      const paragraphs = [...spXml.matchAll(/<a:p[\s>][\s\S]*?<\/a:p>/g)]
        .map((p) => extractTextRuns(p[0]))
        .filter(Boolean);

      if (isTitle && !title && paragraphs.length > 0) {
        title = paragraphs.join(" ");
      } else {
        for (const p of paragraphs) {
          bullets.push(`- ${p}`);
        }
      }
    }

    const heading = title ? `## Slide ${slideNum}: ${title}` : `## Slide ${slideNum}`;
    const body = normalizePageText([heading, ...bullets].join("\n"));
    if (bullets.length > 0 || title) {
      slideBlocks.push(`${makePageMarker(slideNum)}\n${body}`);
    }
  }

  return {
    markdown: slideBlocks.join("\n\n").trim(),
    pageCount: Math.max(1, slidePaths.length),
    rawChars: rawChars || buffer.length,
  };
}
