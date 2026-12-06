import { DOC_NUMBER_PATTERN } from "@/lib/dossier/classify/doc-control";
import { getCheck } from "@/lib/dossier/catalogue/checks";
import type {
  CheckContext,
  CheckDocument,
  Citation,
  FindingDraft,
  FindingKind,
  FindingSeverity,
} from "@/lib/dossier/engine/types";

export function docsInSlots(ctx: CheckContext, slots: readonly string[]): CheckDocument[] {
  return ctx.documents.filter((doc) => doc.slots.some((slot) => slots.includes(slot)));
}

export function docBySlot(ctx: CheckContext, slot: string): CheckDocument | null {
  return ctx.documents.find((doc) => doc.slots.includes(slot)) ?? null;
}

export function docByNumber(ctx: CheckContext, docNumber: string): CheckDocument | null {
  return ctx.documents.find((doc) => doc.docNumber === docNumber) ?? null;
}

export function registerDoc(ctx: CheckContext): CheckDocument | null {
  if (!ctx.register?.docNumber) return docBySlot(ctx, "dossier_index");
  return docByNumber(ctx, ctx.register.docNumber) ?? docBySlot(ctx, "dossier_index");
}

/** Doc-number families used in this dossier ("ND-"), so "SOP-RM-01" or "RC-02" are not read as document citations. */
export function docNumberPrefixes(ctx: CheckContext): Set<string> {
  const prefixes = new Set<string>();
  for (const number of ctx.knownDocNumbers) {
    const head = number.split("-")[0];
    if (head) prefixes.add(`${head}-`);
  }
  return prefixes;
}

export type DocReference = {
  docNumber: string;
  revision: string | null;
  /** "§10", "§4–§5" as written. */
  sections: string[];
  /** Exact text of the reference ("ND-AP-611 rev 2 §10"). */
  text: string;
};

const REF_PATTERN = new RegExp(
  String.raw`(${DOC_NUMBER_PATTERN.source.replace(/^\\b|\\b$/g, "")})` +
    String.raw`(?:\s+rev(?:ision)?\.?\s*([A-Z0-9](?:[A-Z0-9.]*[A-Z0-9])?))?` +
    String.raw`((?:\s*(?:[A-Za-z][A-Za-z ]{0,40}?)?\s*§\s*\d+(?:\.\d+)*(?:\s*[–-]\s*§?\s*\d+(?:\.\d+)*)?(?:\s*,\s*§?\s*\d+(?:\.\d+)*)*)?)`,
  "g"
);

/** Controlled-document citations in a line of text ("ND-RM-501 rev 2 §4; ND-LB-201 rev D §8"). */
export function documentReferences(text: string, prefixes: Set<string>): DocReference[] {
  const refs: DocReference[] = [];
  for (const match of text.matchAll(REF_PATTERN)) {
    const docNumber = match[1]!;
    if (![...prefixes].some((prefix) => docNumber.startsWith(prefix))) continue;
    const sectionPart = match[3] ?? "";
    const sections = [...sectionPart.matchAll(/§\s*(\d+(?:\.\d+)*)/g)].map((m) => m[1]!);
    const rangeEnd = /[–-]\s*§?\s*(\d+(?:\.\d+)*)\s*$/.exec(sectionPart);
    if (rangeEnd && !sections.includes(rangeEnd[1]!)) sections.push(rangeEnd[1]!);
    refs.push({
      docNumber,
      revision: match[2] ?? null,
      sections,
      text: match[0].trim(),
    });
  }
  return refs;
}

export function finding(
  input: Omit<FindingDraft, "needsExpert" | "method" | "catalogueRefs"> & {
    method?: FindingDraft["method"];
    needsExpert?: boolean;
    catalogueRefs?: string[];
  }
): FindingDraft {
  const check = getCheck(input.checkId);
  return {
    method: "rule",
    needsExpert: check?.needsExpert ?? false,
    catalogueRefs: [],
    ...input,
    citations: dedupeCitations(input.citations),
  };
}

function dedupeCitations(citations: Citation[]): Citation[] {
  const seen = new Set<string>();
  return citations.filter((citation) => {
    const key = `${citation.versionId}|${citation.quote}|${citation.role}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

export type { FindingKind, FindingSeverity };

/** Most common value; ties keep the first seen. */
export function majority<T>(values: T[], key: (value: T) => string = String): T | null {
  const counts = new Map<string, { value: T; count: number }>();
  for (const value of values) {
    const k = key(value);
    const entry = counts.get(k) ?? { value, count: 0 };
    entry.count += 1;
    counts.set(k, entry);
  }
  let best: { value: T; count: number } | null = null;
  for (const entry of counts.values()) if (!best || entry.count > best.count) best = entry;
  return best?.value ?? null;
}

export const quoteList = (values: string[]) => values.map((value) => `'${value}'`).join(", ");
