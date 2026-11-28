import { decodeHtmlEntities, htmlToCompactMarkdown, isAllowedHttpsUrl } from "./htmlCleaner.js";

const STACK_API_BASE = "https://api.stackexchange.com/2.3";
const USER_AGENT = "VerityAcademicAssistant/1.0 (Universal Academic Q&A Tool)";

// Routes academic queries across Stack Exchange's specialized university-level Q&A communities
const DISCIPLINE_SITES = [
  {
    site: "biology",
    label: "Biology Stack Exchange",
    pattern: /\b(cell|dna|rna|protein|enzyme|gene|crispr|mitosis|meiosis|neuron|heart|blood|immune|bacteria|virus|photosynthesis|ecology|evolution|anatomy|physiology|metabolism)\b/i,
  },
  {
    site: "chemistry",
    label: "Chemistry Stack Exchange",
    pattern: /\b(molecule|atom|molar|acid|base|ph\b|redox|covalent|ionic|orbital|enthalpy|organic chemistry|stoichiometry|catalyst|polymer|titration|periodic table)\b/i,
  },
  {
    site: "physics",
    label: "Physics Stack Exchange",
    pattern: /\b(thermodynamics|entropy|quantum|relativity|photon|electromagnetic|newton|momentum|torque|wavefunction|velocity|gravity|circuit|kirchhoff|optics|fluid mechanics)\b/i,
  },
  {
    site: "math",
    label: "Mathematics Stack Exchange",
    pattern: /\b(theorem|integral|derivative|calculus|matrix|eigenvalue|eigenvector|topology|prime|group theory|differential equation|probability|bayes|linear algebra|limit|converge|proof)\b/i,
  },
  {
    site: "economics",
    label: "Economics Stack Exchange",
    pattern: /\b(inflation|gdp|monetary|fiscal|keynesian|microeconomics|macroeconomics|elasticity|monopoly|oligopoly|interest rate|central bank|phillips curve|supply and demand|tariff|market)\b/i,
  },
  {
    site: "history",
    label: "History Stack Exchange",
    pattern: /\b(empire|treaty|war\b|revolution|dynasty|century|colonial|medieval|renaissance|cold war|ancient|historian|feudal|industrial revolution|civilization|constitution)\b/i,
  },
  {
    site: "law",
    label: "Law Stack Exchange",
    pattern: /\b(statute|tort|contract law|common law|civil law|stare decisis|jurisdiction|constitutional|supreme court|precedent|liability|mens rea|criminal law|intellectual property)\b/i,
  },
  {
    site: "psychology",
    label: "Psychology & Neuroscience SE",
    pattern: /\b(cognitive|conditioning|pavlov|piaget|freud|memory|dopamine|neurotransmitter|behaviorism|perception|social psychology|attachment theory|neuroplasticity)\b/i,
  },
  {
    site: "literature",
    label: "Literature Stack Exchange",
    pattern: /\b(shakespeare|novel|poetry|metaphor|sonnet|narrator|modernism|romanticism|tragedy|protagonist|literary|allegory)\b/i,
  },
  {
    site: "engineering",
    label: "Engineering Stack Exchange",
    pattern: /\b(beam|stress|strain|pid controller|heat transfer|gear|turbine|civil engineering|mechanical|structural|control system|reynolds number)\b/i,
  },
  {
    site: "stackoverflow",
    label: "Stack Overflow",
    pattern: /\b(code|javascript|python|java|react|sql|api|compiler|array|linked list|mergesort|quicksort|big-o|time complexity|async|promise|pointer|docker|git|algorithm)\b/i,
  },
];

export function detectStackExchangeSite(query) {
  for (const entry of DISCIPLINE_SITES) {
    if (entry.pattern.test(query)) {
      return entry;
    }
  }
  return null;
}

export async function searchStackExchangeNetwork(query, limit = 2) {
  const matched = detectStackExchangeSite(query);
  if (!matched) return [];

  const { site, label } = matched;
  const searchUrl =
    `${STACK_API_BASE}/search/advanced` +
    `?order=desc&sort=relevance&answers=1&pagesize=${limit}` +
    `&site=${encodeURIComponent(site)}&q=${encodeURIComponent(query)}`;

  const qRes = await fetch(searchUrl, {
    headers: { "User-Agent": USER_AGENT, Accept: "application/json" },
    signal: AbortSignal.timeout(6500),
  });
  if (!qRes.ok) return [];

  const qData = await qRes.json();
  const questions = (qData.items || []).slice(0, limit);
  if (questions.length === 0) return [];

  const questionIds = questions.map((q) => q.question_id).join(";");
  const ansUrl =
    `${STACK_API_BASE}/questions/${questionIds}/answers` +
    `?order=desc&sort=votes&site=${encodeURIComponent(site)}&pagesize=6&filter=withbody`;

  const ansRes = await fetch(ansUrl, {
    headers: { "User-Agent": USER_AGENT, Accept: "application/json" },
    signal: AbortSignal.timeout(6500),
  });

  const answersByQuestion = new Map();
  if (ansRes.ok) {
    const ansData = await ansRes.json();
    for (const ans of ansData.items || []) {
      const existing = answersByQuestion.get(ans.question_id);
      if (!existing || (ans.is_accepted && !existing.is_accepted) || ans.score > existing.score) {
        answersByQuestion.set(ans.question_id, ans);
      }
    }
  }

  return questions
    .map((q) => {
      const bestAns = answersByQuestion.get(q.question_id);
      const snippet = bestAns
        ? htmlToCompactMarkdown(bestAns.body, 580)
        : decodeHtmlEntities(q.title);

      let directUrl = q.link;
      if (bestAns && q.link) {
        try {
          const origin = new URL(q.link).origin;
          directUrl = `${origin}/a/${bestAns.answer_id}`;
        } catch {
          directUrl = q.link;
        }
      }

      if (!isAllowedHttpsUrl(directUrl) || snippet.length < 25) return null;

      const votes = bestAns ? bestAns.score : q.score;
      const acceptedLabel = bestAns?.is_accepted ? "Accepted Solution" : "Expert Community Answer";

      return {
        sourceType: site === "stackoverflow" ? "stackoverflow" : "stackexchange",
        sourceLabel: label,
        title: decodeHtmlEntities(q.title),
        url: directUrl,
        author: decodeHtmlEntities(
          bestAns?.owner?.display_name || q.owner?.display_name || `${label} Contributor`
        ),
        publishedYear: bestAns?.creation_date
          ? new Date(bestAns.creation_date * 1000).getUTCFullYear()
          : null,
        reliabilityBadge: `${acceptedLabel} · ${votes} votes`,
        quote: snippet,
        score: (bestAns?.is_accepted ? 0.93 : 0.85) + Math.min(0.03, Math.max(0, votes) / 1000),
      };
    })
    .filter(Boolean);
}
