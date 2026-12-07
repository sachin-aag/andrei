import { getSlot } from "@/lib/dossier/catalogue/slots";
import type { IndexRegisterEntry } from "@/lib/dossier/classify/index-register";

/**
 * Rule-first slot classification (Module 2 §5): title-page phrase,
 * filename, the dossier's own index (register title + Annex reference),
 * learned doc-number patterns and folder path. Each signal adds weight;
 * the evidence quote is the text that matched.
 */

export const AUTO_ACCEPT_THRESHOLD = 0.9;
export const QUEUE_THRESHOLD = 0.5;

const TITLE_RULES: readonly { slot: string; pattern: RegExp }[] = [
  { slot: "dossier_index", pattern: /\b(documentation index|document index|table of contents|document register)\b/i },
  { slot: "nb_application", pattern: /\bapplication (form|for conformity assessment)\b/i },
  { slot: "nb_certificate", pattern: /\b(ec|eu|nb|notified body|ivdr)?\s*certificate\b(?! of analysis)/i },
  { slot: "nb_findings", pattern: /\b(deficienc\w*|nonconformit\w*|technical documentation assessment report)\b/i },
  { slot: "fda_ai_letter", pattern: /\b(additional information (request|letter)|ai (request|letter))\b/i },
  { slot: "device_description", pattern: /\b(device|product) description\b/i },
  { slot: "udi_register", pattern: /\b(udi(-di)? (register|list)|variant list)\b/i },
  { slot: "intended_purpose", pattern: /^intended (purpose|use)( statement)?$/i },
  { slot: "classification_rationale", pattern: /\b(classification (rationale|memo|justification)|qualification and classification)\b/i },
  { slot: "accessories_generations", pattern: /\b(previous generations?|accessor(y|ies) list)\b/i },
  { slot: "labels", pattern: /\b(label(s| text| artwork| set)?|carton labell?ing)\b/i },
  { slot: "ifu", pattern: /\b(instructions for use|ifu|package insert|kit handbook)\b/i },
  { slot: "eu_doc", pattern: /\bdeclaration of conformity\b/i },
  { slot: "ssp", pattern: /\b(summary of safety and performance|ssp)\b/i },
  { slot: "design", pattern: /\b(design (and development|and manufactur(ing|e)( information)?|specification|history)|critical ingredients?|bill of materials|algorithm description)\b/i },
  { slot: "manufacturing", pattern: /\b(manufacturing (process|description|information|sites?)|design and manufactur(ing|e)|site list|production process)\b/i },
  { slot: "gspr_checklist", pattern: /\b(gspr|general safety and performance requirements|essential requirements checklist)\b/i },
  { slot: "risk_management", pattern: /\b(risk management|risk analysis|benefit[- ]risk|fmea|hazard analysis)\b/i },
  {
    slot: "analytical_performance",
    pattern: /\b(analytical performance|analytical sensitivity|limit of detection|precision study|interference study|cross[- ]reactivity|method comparison|trueness)\b/i,
  },
  { slot: "stability", pattern: /\b(stability (study|report)|shelf[- ]life (study|report)|specimen stability)\b/i },
  {
    slot: "special_verification",
    pattern: /\b(software (verification|validation|v&v)|sterili[sz]ation (validation|report)|biological origin|electrical safety|emc test|usability (file|validation|engineering))\b/i,
  },
  { slot: "pep", pattern: /\bperformance evaluation plan\b/i },
  { slot: "scientific_validity", pattern: /\bscientific validity (report)?\b/i },
  { slot: "clinical_performance", pattern: /\b(clinical performance (study|report)|cpsp|clinical study report)\b/i },
  { slot: "per", pattern: /\bperformance evaluation report\b/i },
  { slot: "pms_plan", pattern: /\b(post[- ]market surveillance plan|pms plan)\b/i },
  { slot: "pmpf", pattern: /\b(pmpf|post[- ]market performance follow[- ]up)\b/i },
  { slot: "pms_report_psur", pattern: /\b(psur|periodic safety update|post[- ]market surveillance report|pms report)\b/i },
  // MDR (plan 2, P17)
  { slot: "sscp", pattern: /\b(summary of safety and clinical performance|sscp)\b/i },
  { slot: "implant_card", pattern: /\b(implant card|patient implant (card|information))\b/i },
  { slot: "cep", pattern: /\bclinical evaluation plan\b/i },
  { slot: "cer", pattern: /\bclinical evaluation report\b/i },
  { slot: "pmcf", pattern: /\b(pmcf|post[- ]market clinical follow[- ]up)\b/i },
  { slot: "biological_evaluation", pattern: /\b(biological evaluation|biocompatibility)\b/i },
  { slot: "sterilisation_validation", pattern: /\b(sterili[sz]ation (and packaging )?validation|sterile barrier)\b/i },
  { slot: "shelf_life", pattern: /\b(shelf[- ]life (and (ageing|aging|lifetime|expected lifetime|service life) )?(study|report|studies|justification)|(accelerated|real[- ]time) ag(e)?ing|(expected |device |service )?lifetime (report|study|justification|verification))\b/i },
  { slot: "software_lifecycle", pattern: /\b(iec 62304|software (lifecycle|life cycle))\b/i },
  { slot: "usability", pattern: /\b(usability engineering|human factors|iec 62366)\b/i },
  { slot: "preclinical_testing", pattern: /\b(bench (testing|test report)|pre-?clinical (testing|evaluation)|design verification report)\b/i },
  { slot: "measuring_accuracy", pattern: /\b(measuring (function|accuracy)|metrolog\w+ (report|evidence))\b/i },
  // US submission (plan 2, P9)
  { slot: "us_cover_letter", pattern: /\b(cover letter|estar)\b/i },
  { slot: "us_indications_form", pattern: /\b(form (fda )?3881|indications for use( statement| form)?)\b/i },
  { slot: "us_510k_summary", pattern: /\b510\s?\(?k\)? (summary|statement)\b/i },
  { slot: "us_se_comparison", pattern: /\b(substantial equivalence|predicate (device )?comparison)\b/i },
  { slot: "us_truthful_accurate", pattern: /\btruthful and accurate\b/i },
  { slot: "us_software_cyber", pattern: /\b(cybersecurity|software documentation|software bill of materials|sbom)\b/i },
  { slot: "qms_not_td", pattern: /\b(sop|standard operating procedure|quality manual|training record)\b/i },
];

/** Index "Annex/Article" column → slot (IVDR Annex II/III numbering). */
const REFERENCE_RULES: readonly { slot: string; pattern: RegExp }[] = [
  { slot: "ifu", pattern: /Annex I 20\.4/i },
  { slot: "labels", pattern: /Annex I 20\.2/i },
  { slot: "device_description", pattern: /Annex II 1(\b|\.)/i },
  { slot: "gspr_checklist", pattern: /Annex II 4\b/i },
  { slot: "risk_management", pattern: /Annex II 5\b/i },
  { slot: "analytical_performance", pattern: /Annex II 6\.1\b/i },
  { slot: "pep", pattern: /Annex XIII 1\.1\b/i },
  { slot: "per", pattern: /Annex XIII 1\.3/i },
  { slot: "pmpf", pattern: /Annex III 1\(b\)|Annex XIII Part B/i },
  { slot: "pms_plan", pattern: /Annex III 1(?!\()/i },
  { slot: "ssp", pattern: /Article 29/i },
  { slot: "sscp", pattern: /Article 32/i },
  { slot: "implant_card", pattern: /Article 18/i },
  { slot: "cer", pattern: /Annex XIV Part A|Article 61/i },
  { slot: "pmcf", pattern: /Annex XIV Part B/i },
  { slot: "eu_doc", pattern: /Annex IV\b/i },
  { slot: "design", pattern: /Annex II 3(\b|\.)/i },
  { slot: "manufacturing", pattern: /Annex II 3(\b|\.)/i },
];

/**
 * Multi-purpose files: section headings that fill another slot, but only
 * inside a document whose primary slot usually embeds them (a PER that
 * summarises clinical performance is not the clinical performance report).
 */
const SECTION_RULES: readonly { primary: string; slot: string; heading: RegExp }[] = [
  { primary: "device_description", slot: "udi_register", heading: /\b(variants?|udi)/i },
  { primary: "device_description", slot: "intended_purpose", heading: /\bintended (purpose|use)\b/i },
  { primary: "device_description", slot: "classification_rationale", heading: /\bclassification\b/i },
  {
    primary: "device_description",
    slot: "accessories_generations",
    heading: /\b(previous|similar) (and similar )?generations?|accessor|devices used in combination/i,
  },
  { primary: "analytical_performance", slot: "stability", heading: /\bstability\b/i },
];

export type SlotSignal = "title" | "filename" | "register" | "pattern" | "folder" | "section";

export type SlotSuggestion = {
  slot: string;
  confidence: number;
  signals: SlotSignal[];
  evidenceQuote: string;
  sectionAnchor: string | null;
};

const WEIGHTS: Record<Exclude<SlotSignal, "section">, number> = {
  title: 0.7,
  filename: 0.25,
  register: 0.5,
  pattern: 0.25,
  folder: 0.1,
};
const SECTION_CONFIDENCE = 0.92;

const clean = (value: string) => value.replace(/\.[a-z0-9]{2,4}$/i, "").replace(/[_]+/g, " ");

function matchingSlots(text: string): string[] {
  if (!text) return [];
  return TITLE_RULES.filter((rule) => rule.pattern.test(text)).map((rule) => rule.slot);
}

export type LearnedPattern = { pattern: string; slotKey: string };

export type SlotRuleInput = {
  filename: string;
  relativePath: string;
  title: string | null;
  docNumber: string | null;
  body: string;
  register: IndexRegisterEntry | null;
  learnedPatterns: readonly LearnedPattern[];
  /** Device type of the dossier; absent = IVD. */
  product?: "ivd" | "md";
};

const slotFitsProduct = (slot: string, product: "ivd" | "md") => getSlot(slot)?.applicability?.products?.includes(product) ?? true;

/** Doc-number prefix used as a learned pattern ("ND-LB-201" → "ND-LB-"). */
export function docNumberPrefix(docNumber: string): string | null {
  const match = /^(.*-)\d{2,5}(?:-[A-Z]\d{1,3})?$/.exec(docNumber);
  return match ? match[1]! : null;
}

function headingsOf(body: string): string[] {
  return body
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => /^\d+(\.\d+)*\s+\S/.test(line) && line.length <= 90);
}

export function suggestSlots(input: SlotRuleInput): SlotSuggestion[] {
  const scores = new Map<string, { score: number; signals: SlotSignal[]; quote: string }>();
  const product = input.product ?? "ivd";
  const add = (slot: string, signal: Exclude<SlotSignal, "section">, quote: string) => {
    if (!slotFitsProduct(slot, product)) return;
    const entry = scores.get(slot) ?? { score: 0, signals: [], quote };
    if (entry.signals.includes(signal)) return;
    entry.score += WEIGHTS[signal];
    entry.signals.push(signal);
    // Prefer the title line as the evidence quote.
    if (signal === "title") entry.quote = quote;
    scores.set(slot, entry);
  };

  const title = input.title ?? "";
  for (const slot of matchingSlots(title)) add(slot, "title", title);
  const filename = clean(input.filename);
  for (const slot of matchingSlots(filename)) add(slot, "filename", input.filename);
  if (input.register) {
    for (const slot of matchingSlots(input.register.title)) {
      add(slot, "register", `${input.register.docNumber} ${input.register.title}${input.register.reference ? ` (${input.register.reference})` : ""}`);
    }
    for (const rule of REFERENCE_RULES) {
      if (input.register.reference && rule.pattern.test(input.register.reference)) {
        add(rule.slot, "register", `${input.register.docNumber} ${input.register.title} (${input.register.reference})`);
      }
    }
  }
  if (input.docNumber) {
    const prefix = docNumberPrefix(input.docNumber);
    // A prefix shared by several document types (ND-TD- → index, device
    // description, GSPR) says nothing; only single-slot prefixes count.
    const learnedSlots = [
      ...new Set(input.learnedPatterns.filter((learned) => learned.pattern === prefix).map((l) => l.slotKey)),
    ];
    if (prefix && learnedSlots.length === 1) {
      add(learnedSlots[0]!, "pattern", `${input.docNumber} (learned from confirmed ${prefix}… files)`);
    }
  }
  const folders = input.relativePath.split("/").slice(0, -1).map(clean).join(" / ");
  for (const slot of matchingSlots(folders)) add(slot, "folder", folders);

  const ranked = [...scores.entries()]
    .map(([slot, entry]) => ({
      slot,
      confidence: Math.min(0.99, Math.round(entry.score * 100) / 100),
      signals: entry.signals,
      evidenceQuote: entry.quote,
      sectionAnchor: null as string | null,
    }))
    .filter((suggestion) => suggestion.confidence >= QUEUE_THRESHOLD)
    .sort((a, b) => b.confidence - a.confidence);
  if (ranked.length === 0) return [];

  // The strongest slot is the file's primary; a close runner-up is kept so a
  // person can decide (multi-slot / conflict cases go to the queue).
  const primary = ranked[0]!;
  const kept = ranked.filter((s) => s === primary || primary.confidence - s.confidence <= 0.1);
  if (kept.length > 1) {
    for (const suggestion of kept) suggestion.confidence = Math.min(suggestion.confidence, AUTO_ACCEPT_THRESHOLD - 0.05);
  }

  const headings = headingsOf(input.body);
  for (const rule of SECTION_RULES) {
    if (rule.primary !== primary.slot || kept.some((s) => s.slot === rule.slot) || !slotFitsProduct(rule.slot, product)) continue;
    const heading = headings.find((line) => rule.heading.test(line));
    if (!heading) continue;
    kept.push({
      slot: rule.slot,
      confidence: Math.min(SECTION_CONFIDENCE, primary.confidence),
      signals: ["section"],
      evidenceQuote: heading,
      sectionAnchor: heading,
    });
  }
  return kept;
}
