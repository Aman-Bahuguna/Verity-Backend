// Builds a clear, proof-backed academic explanation strictly from retrieved reliable sources
// (Stack Overflow accepted answers, peer-reviewed papers, Wikipedia, and uploaded .md pages).
export function synthesizeGroundedAcademicAnswer(question, rankedSources) {
  if (!rankedSources || rankedSources.length === 0) {
    return {
      status: "no_match",
      answer:
        "I could not verify a reliable proof-backed answer for this query across the selected sources. Try broadening your source filter or phrasing the academic concept more specifically.",
      citations: [],
    };
  }

  const numbered = rankedSources.slice(0, 5).map((src, idx) => ({
    ...src,
    refNumber: idx + 1,
  }));

  const primary = numbered[0];
  const supporting = numbered.slice(1);

  const cleanLeadSentences = (text, maxSentences = 3) =>
    String(text || "")
      .replace(/```[\s\S]*?```/g, "")
      .replace(/\s+/g, " ")
      .trim()
      .split(/(?<=[.!?])\s+/)
      .filter((s) => s.length >= 20)
      .slice(0, maxSentences)
      .join(" ");

  const codeBlockMatch = String(primary.quote || "").match(/```[\s\S]*?```/);
  const primarySummary = cleanLeadSentences(primary.quote, 3) || primary.quote.slice(0, 360);
  const primaryTag = primary.page ? `[${primary.refNumber} · p.${primary.page}]` : `[${primary.refNumber}]`;

  const lines = [`${primarySummary} ${primaryTag}`];

  if (codeBlockMatch) {
    lines.push(codeBlockMatch[0]);
  }

  if (supporting.length > 0) {
    const takeaways = supporting
      .map((src) => {
        const brief = cleanLeadSentences(src.quote, 2) || src.quote.slice(0, 220);
        const tag = src.page ? `[${src.refNumber} · p.${src.page}]` : `[${src.refNumber}]`;
        return `• ${src.sourceLabel} (${src.title}): ${brief} ${tag}`;
      })
      .slice(0, 3);

    lines.push(`Supporting academic evidence:\n${takeaways.join("\n")}`);
  }

  const provenanceFooter = numbered
    .map((s) => `[${s.refNumber}] ${s.sourceLabel} — ${s.title}${s.page ? ` (Page ${s.page})` : ""}`)
    .join(" | ");

  lines.push(`Picked from: ${provenanceFooter}`);

  return {
    status: "ok",
    answer: lines.join("\n\n"),
    citations: numbered,
  };
}
