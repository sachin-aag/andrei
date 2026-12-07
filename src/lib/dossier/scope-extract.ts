import type { DossierVariant } from "@/lib/dossier/scope";

/**
 * Deterministic scope pre-fill from document text (DoC, certificate,
 * device description, SSP). Word tables arrive one cell per line, so most
 * values are "the line after the label". Every candidate keeps the quote it
 * came from; values are never guessed or normalised beyond trimming
 * (a letter O in a Basic UDI-DI must survive to be flagged later).
 */

export type ScopeCandidateField =
  | "manufacturerName"
  | "srn"
  | "tradeName"
  | "basicUdiDi"
  | "deviceClass"
  | "classificationRule"
  | "nbName"
  | "nbNumber"
  | "certificateNumber"
  | "conformityRoute"
  // US (FDA), from a 510(k) summary, Form 3881 or cover letter (plan 2, P8)
  | "usClass"
  | "usProductCode"
  | "usRegulationNumber"
  | "usPredicate"
  | "usSubmissionNumber";

export type ScopeCandidate = { value: string; quote: string };

export type ScopeCandidates = Partial<Record<ScopeCandidateField, ScopeCandidate>> & {
  variants?: (DossierVariant & { quote: string })[];
};

const SRN = /\b[A-Z]{2}-MF-\d{9}(?:-[A-Z]+)?\b/;
const CLASS = /\bClass\s+([A-D])\b/;
const RULE = /\bRule\s+(\d+(?:\s?\([a-z]\))?)/i;
const NB_NUMBER = /\bNB\s+(\d{4})\b/;
const ROUTE = /Annex\s+(?:IX|X|XI|IV)[^.;()]*?(?:Chapters?\s+[IVX]+(?:,\s*[IVX]+)*(?:\s+and\s+[IVX]+)?|and Annex XI)?(?=\s*[(;.]|$)/;

function linesOf(text: string): string[] {
  return text
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);
}

/** Value on the line after a table label (label may carry an "item number" prefix). */
function valueAfter(lines: string[], label: RegExp): { value: string; quote: string } | null {
  for (let i = 0; i < lines.length - 1; i += 1) {
    const line = lines[i]!.replace(/^\d+\s+/, "");
    if (label.test(line)) {
      const value = lines[i + 1]!;
      if (value && !label.test(value)) return { value, quote: `${lines[i]} ${value}` };
    }
  }
  return null;
}

function inlineValue(lines: string[], pattern: RegExp): { value: string; quote: string } | null {
  for (const line of lines) {
    const match = pattern.exec(line);
    if (match?.[1]) return { value: match[1].trim(), quote: line };
  }
  return null;
}

const looksLikeRef = (line: string) => /^[A-Z0-9][A-Z0-9-]{3,29}$/.test(line) && /\d/.test(line) && /-/.test(line);
const looksLikeUdiDi = (line: string) => /UDI/i.test(line) || /^\(01\)\s?\d{14}/.test(line) || /^\d{14}$/.test(line);

function extractVariants(lines: string[]): (DossierVariant & { quote: string })[] {
  const variants: (DossierVariant & { quote: string })[] = [];
  for (let i = 0; i < lines.length - 2; i += 1) {
    const ref = lines[i]!;
    if (!looksLikeRef(ref) || looksLikeUdiDi(ref)) continue;
    // REF | configuration | UDI-DI  or  REF | UDI-DI
    const [a, b] = [lines[i + 1]!, lines[i + 2]!];
    const udiDi = looksLikeUdiDi(a) ? a : looksLikeUdiDi(b) ? b : null;
    if (!udiDi || /basic/i.test(udiDi)) continue;
    const name = udiDi === b ? a : "";
    if (variants.some((v) => v.catalogueNumber === ref)) continue;
    variants.push({ catalogueNumber: ref, name, udiDi, quote: [ref, name, udiDi].filter(Boolean).join(" | ") });
  }
  return variants;
}

export function extractScopeCandidates(text: string): ScopeCandidates {
  const lines = linesOf(text);
  const out: ScopeCandidates = {};

  const basic = valueAfter(lines, /^Basic UDI-DI$/i) ?? inlineValue(lines, /Basic UDI-DI[:\s]+([A-Z0-9][A-Z0-9-]{5,})/i);
  if (basic) out.basicUdiDi = basic;

  const manufacturer =
    valueAfter(lines, /^Manufacturer$/i) ?? valueAfter(lines, /^Manufacturer, SRN, address$/i);
  if (manufacturer) {
    out.manufacturerName = { value: manufacturer.value.split(",")[0]!.replace(SRN, "").trim(), quote: manufacturer.quote };
  }

  const srnLine = valueAfter(lines, /^SRN$/i) ?? inlineValue(lines, new RegExp(`(${SRN.source})`));
  if (srnLine) {
    const match = SRN.exec(srnLine.value);
    if (match) out.srn = { value: match[0], quote: srnLine.quote };
  }

  const trade =
    valueAfter(lines, /^Trade name$/i) ??
    valueAfter(lines, /^Product \/ trade name, references, intended purpose$/i) ??
    valueAfter(lines, /^Product$/i);
  if (trade) out.tradeName = { value: trade.value.split(";")[0]!.trim(), quote: trade.quote };

  const classLine = valueAfter(lines, /^(Risk class|Class)$/i) ?? inlineValue(lines, /(Class\s+[A-D]\b.*)/);
  if (classLine) {
    const match = CLASS.exec(classLine.value);
    if (match) out.deviceClass = { value: match[1]!, quote: classLine.quote };
    const rule = RULE.exec(classLine.value);
    if (rule) out.classificationRule = { value: `Annex VIII, Rule ${rule[1]!.replace(/\s/g, "")}`, quote: classLine.quote };
  }
  const ruleLine = valueAfter(lines, /^Classification rule$/i);
  if (ruleLine) {
    const rule = RULE.exec(ruleLine.value);
    if (rule) out.classificationRule = { value: `Annex VIII, Rule ${rule[1]!.replace(/\s/g, "")}`, quote: ruleLine.quote };
  }

  const nbLine =
    valueAfter(lines, /^Notified body$/i) ??
    valueAfter(lines, /^Notified body, procedure, certificate$/i) ??
    inlineValue(lines, /(.*\bNB\s+\d{4}\b.*)/);
  if (nbLine) {
    const number = NB_NUMBER.exec(nbLine.value);
    if (number) out.nbNumber = { value: number[1]!, quote: nbLine.quote };
    const name = nbLine.value.split(/,\s*NB\s+\d{4}/)[0]?.trim();
    if (name && name !== nbLine.value) out.nbName = { value: name, quote: nbLine.quote };
    const cert = /certificate\s+([A-Z0-9][A-Z0-9-]{5,})/i.exec(nbLine.value);
    if (cert) out.certificateNumber = { value: cert[1]!, quote: nbLine.quote };
    const route = ROUTE.exec(nbLine.value);
    if (route) out.conformityRoute = { value: route[0].trim(), quote: nbLine.quote };
  }
  const certLine = valueAfter(lines, /^Certificate( number| \(expected\))?$/i);
  if (certLine) out.certificateNumber = { value: certLine.value.split(/[\s;,]/)[0]!, quote: certLine.quote };
  const routeLine = valueAfter(lines, /^Conformity assessment (route|procedure)$/i);
  if (routeLine) {
    const route = ROUTE.exec(routeLine.value);
    out.conformityRoute = { value: (route?.[0] ?? routeLine.value).trim(), quote: routeLine.quote };
  }

  extractUsCandidates(lines, out);

  const variants = extractVariants(lines);
  if (variants.length > 0) out.variants = variants;
  return out;
}

const FDA_NUMBER = /\b((?:K|DEN|P)\d{6})\b/;

function extractUsCandidates(lines: string[], out: ScopeCandidates) {
  const code = valueAfter(lines, /^(FDA )?product code[s]?:?$/i) ?? inlineValue(lines, /product code[s]?[:\s]+([A-Z]{3})\b/i);
  const codeValue = code && /^[A-Z]{3}\b/.exec(code.value)?.[0];
  if (code && codeValue) out.usProductCode = { value: codeValue, quote: code.quote };

  const regulation = valueAfter(lines, /^(classification )?regulation( number)?:?$/i) ?? inlineValue(lines, /regulation(?: number)?[:\s]+(21\s*CFR\s*\d{3}\.\d{1,4})/i);
  const regulationValue = regulation && /(\d{3}\.\d{1,4})/.exec(regulation.value)?.[1];
  if (regulation && regulationValue) out.usRegulationNumber = { value: regulationValue, quote: regulation.quote };

  const usClass = valueAfter(lines, /^(device|regulatory) class:?$/i) ?? inlineValue(lines, /(?:device|regulatory) class[:\s]+(Class\s+I{1,3}\b|I{1,3}\b)/i);
  const classValue = usClass && /\b(I{1,3})\b/.exec(usClass.value.replace(/^Class\s+/i, ""))?.[1];
  if (usClass && classValue) out.usClass = { value: classValue, quote: usClass.quote };

  const predicate = valueAfter(lines, /^(legally marketed )?predicate( device)?s?:?$/i) ?? inlineValue(lines, /predicate(?: device)?[^:]*:\s*(.*\b(?:K|DEN|P)\d{6}\b.*)/i);
  const predicateValue = predicate && FDA_NUMBER.exec(predicate.value)?.[1];
  if (predicate && predicateValue) out.usPredicate = { value: predicateValue, quote: predicate.quote };

  const submission = valueAfter(lines, /^(510\(k\)|submission) number:?$/i) ?? inlineValue(lines, /(?:510\(k\)|submission) number[:\s]+((?:K|DEN|P)\d{6})\b/i);
  const submissionValue = submission && FDA_NUMBER.exec(submission.value)?.[1];
  if (submission && submissionValue) out.usSubmissionNumber = { value: submissionValue, quote: submission.quote };
}

export type ScopeSuggestion = {
  value: string;
  source: { versionId: string; filename: string; quote: string };
  /** Other values seen in other documents (conflicts the checks will flag). */
  alternatives: { value: string; filename: string }[];
};

export type ScopeSuggestions = Partial<Record<ScopeCandidateField, ScopeSuggestion>> & {
  variants?: {
    value: DossierVariant[];
    sources: string[];
    alternatives: { value: string; filename: string }[];
  };
};

/**
 * Majority vote per field across documents. Ties prefer the document listed
 * first (callers order device description / certificate ahead of the DoC).
 * Values are compared exactly, so "…CTNG-O1" and "…CTNG-01" stay distinct.
 */
export function mergeScopeCandidates(
  perDocument: readonly { versionId: string; filename: string; candidates: ScopeCandidates }[]
): ScopeSuggestions {
  const fields: ScopeCandidateField[] = [
    "manufacturerName",
    "srn",
    "tradeName",
    "basicUdiDi",
    "deviceClass",
    "classificationRule",
    "nbName",
    "nbNumber",
    "certificateNumber",
    "conformityRoute",
    "usClass",
    "usProductCode",
    "usRegulationNumber",
    "usPredicate",
    "usSubmissionNumber",
  ];
  const out: ScopeSuggestions = {};
  for (const field of fields) {
    const seen = perDocument.flatMap((doc) =>
      doc.candidates[field] ? [{ ...doc.candidates[field]!, versionId: doc.versionId, filename: doc.filename }] : []
    );
    if (seen.length === 0) continue;
    const counts = new Map<string, number>();
    for (const entry of seen) counts.set(entry.value, (counts.get(entry.value) ?? 0) + 1);
    const best = seen.reduce((winner, entry) =>
      (counts.get(entry.value) ?? 0) > (counts.get(winner.value) ?? 0) ? entry : winner
    );
    out[field] = {
      value: best.value,
      source: { versionId: best.versionId, filename: best.filename, quote: best.quote },
      alternatives: seen
        .filter((entry) => entry.value !== best.value)
        .map((entry) => ({ value: entry.value, filename: entry.filename })),
    };
  }
  // Variants: keep catalogue numbers listed by most documents that list variants;
  // report the rest (e.g. a variant only the device description mentions).
  const listing = perDocument.filter((doc) => (doc.candidates.variants?.length ?? 0) > 0);
  if (listing.length > 0) {
    const byRef = new Map<string, { variant: DossierVariant; files: string[] }>();
    for (const doc of listing) {
      for (const found of doc.candidates.variants!) {
        const variant: DossierVariant = { catalogueNumber: found.catalogueNumber, name: found.name, udiDi: found.udiDi };
        const entry = byRef.get(variant.catalogueNumber) ?? { variant, files: [] };
        if (!entry.variant.name && variant.name) entry.variant = { ...entry.variant, name: variant.name };
        entry.files.push(doc.filename);
        byRef.set(variant.catalogueNumber, entry);
      }
    }
    const kept = [...byRef.values()].filter((entry) => entry.files.length * 2 > listing.length);
    out.variants = {
      value: kept.map((entry) => entry.variant),
      sources: listing.map((doc) => doc.filename),
      alternatives: [...byRef.values()]
        .filter((entry) => !kept.includes(entry))
        .map((entry) => ({ value: `${entry.variant.catalogueNumber} (${entry.variant.udiDi})`, filename: entry.files.join(", ") })),
    };
  }
  return out;
}
