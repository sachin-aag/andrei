import { docBySlot, docsInSlots, finding, quoteList } from "@/lib/dossier/engine/checks/helpers";
import { normalizeIdentifier } from "@/lib/dossier/engine/normalize";
import { citeLine, docLabel, documentLines } from "@/lib/dossier/engine/text";
import type { CheckContext, CheckDocument, CheckRunResult, Citation, FindingDraft } from "@/lib/dossier/engine/types";

/**
 * Identity checks (rule): C-01 Basic UDI-DI, C-02 UDI-DI ↔ variant ↔ label
 * carrier, C-03 trade name, C-04 class and rule, C-15 notified body,
 * certificate and CE mark. Reference values come from the confirmed scope;
 * identifiers are compared exactly (CTNG-O1 ≠ CTNG-01).
 */

export function editDistance(a: string, b: string): number {
  const dp = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)] as number[]);
  for (let j = 1; j <= b.length; j += 1) dp[0]![j] = j;
  for (let i = 1; i <= a.length; i += 1) {
    for (let j = 1; j <= b.length; j += 1) {
      dp[i]![j] = Math.min(dp[i - 1]![j]! + 1, dp[i]![j - 1]! + 1, dp[i - 1]![j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
  }
  return dp[a.length]![b.length]!;
}

const escape = (value: string) => value.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&");

/** Tokens that look like an identifier of the same family (same shape, a few characters off). */
function similarTokens(line: string, reference: string): string[] {
  const ref = normalizeIdentifier(reference);
  const out: string[] = [];
  for (const match of line.matchAll(/[A-Za-z0-9][A-Za-z0-9-]{4,}[A-Za-z0-9]/g)) {
    const token = normalizeIdentifier(match[0]);
    if (token === ref) {
      out.push(token);
      continue;
    }
    if (Math.abs(token.length - ref.length) > 2) continue;
    // Same family: shares the prefix up to the last separator.
    const prefix = ref.slice(0, Math.max(ref.lastIndexOf("-"), 4));
    if (!token.startsWith(prefix.slice(0, Math.max(4, prefix.length - 2)))) continue;
    if (editDistance(token, ref) <= 2) out.push(token);
  }
  return out;
}

type Occurrence = { doc: CheckDocument; line: number; value: string };

function occurrences(ctx: CheckContext, find: (line: string) => string[]): Occurrence[] {
  const out: Occurrence[] = [];
  for (const doc of ctx.documents) {
    documentLines(doc).lines.forEach((line, index) => {
      for (const value of find(line)) out.push({ doc, line: index, value });
    });
  }
  return out;
}

const PREFERRED_REFERENCE_SLOTS = ["device_description", "udi_register", "intended_purpose", "eu_doc", "ifu"];

/** A passage carrying the correct value, preferring the device description. */
function referenceCitation(found: Occurrence[], correct: (o: Occurrence) => boolean, excludeDoc?: string): Citation | null {
  const candidates = found.filter((o) => correct(o) && o.doc.versionId !== excludeDoc);
  for (const slot of PREFERRED_REFERENCE_SLOTS) {
    const hit = candidates.find((o) => o.doc.slots.includes(slot));
    if (hit) return citeLine(hit.doc, hit.line, "reference", { value: hit.value });
  }
  const first = candidates[0];
  return first ? citeLine(first.doc, first.line, "reference", { value: first.value }) : null;
}

/** One finding per document carrying a wrong value; quotes every line it appears on. */
function perDocumentDeviations(
  found: Occurrence[],
  isCorrect: (value: string) => boolean,
  build: (doc: CheckDocument, wrong: Occurrence[], reference: Citation | null) => FindingDraft
): FindingDraft[] {
  const byDoc = new Map<string, Occurrence[]>();
  for (const o of found) {
    if (isCorrect(o.value)) continue;
    byDoc.set(o.doc.versionId, [...(byDoc.get(o.doc.versionId) ?? []), o]);
  }
  return [...byDoc.values()].map((wrong) =>
    build(wrong[0]!.doc, wrong, referenceCitation(found, (o) => isCorrect(o.value), wrong[0]!.doc.versionId))
  );
}

// ── C-01 ────────────────────────────────────────────────────────────────

export function checkBasicUdiDi(ctx: CheckContext): CheckRunResult {
  const references = ctx.scope.basicUdiDis.map(normalizeIdentifier).filter(Boolean);
  if (references.length === 0) return { checkId: "C-01", findings: [], skipped: "The scope has no Basic UDI-DI to compare with." };
  const found = occurrences(ctx, (line) => [...new Set(references.flatMap((ref) => similarTokens(line, ref)))]);
  const findings = perDocumentDeviations(found, (value) => references.includes(value), (doc, wrong, reference) => {
    const values = [...new Set(wrong.map((o) => o.value))];
    return finding({
      checkId: "C-01",
      severity: "high",
      kind: "inconsistent",
      fieldType: "basic_udi_di",
      subjectKey: doc.docNumber ?? doc.filename,
      title: `${doc.docNumber ?? doc.filename} gives Basic UDI-DI ${quoteList(values)}; the scope says '${references[0]}'`,
      message: `${docLabel(doc)} carries the Basic UDI-DI ${quoteList(values)}. The confirmed scope and ${reference?.docNumber ?? "the other documents"} carry '${references.join("', '")}'. Identifiers are compared character by character: ${describeDifference(values[0]!, references[0]!)}.`,
      referenceValue: references.join(", "),
      citations: [...wrong.map((o) => citeLine(o.doc, o.line, "deviation", { value: o.value })), ...(reference ? [reference] : [])],
      catalogueRefs: ["T-1.1(b)", "LA-DoC", "LA-SSP"],
    });
  });
  return { checkId: "C-01", findings, skipped: null };
}

export function describeDifference(wrong: string, right: string): string {
  if (wrong.length < right.length) return `'${wrong}' is ${right.length - wrong.length} character${right.length - wrong.length === 1 ? "" : "s"} shorter`;
  for (let i = 0; i < Math.min(wrong.length, right.length); i += 1) {
    if (wrong[i] !== right[i]) {
      const letterDigit = /[A-Za-z]/.test(wrong[i]!) !== /[A-Za-z]/.test(right[i]!);
      return `character ${i + 1} is '${wrong[i]}' instead of '${right[i]}'${letterDigit ? " (a letter where a digit belongs, or the reverse)" : ""}`;
    }
  }
  return `'${wrong}' differs from '${right}'`;
}

// ── C-02 ────────────────────────────────────────────────────────────────

/** Regex for a family of identifiers: the examples with their trailing digits generalised. */
function familyPattern(examples: string[], fallback: RegExp): RegExp {
  const prefixes = [...new Set(examples.map((e) => e.replace(/\d+$/, "")).filter((p) => p.length >= 3))];
  if (prefixes.length === 0) return fallback;
  return new RegExp(`(?:${prefixes.map(escape).join("|")})\\d+`, "g");
}

type Pair = { doc: CheckDocument; ref: string; udi: string; line: number };

/**
 * Example identifiers from the documents themselves, for when the scope
 * has no variant list: UDI-DIs from "(01)" carriers and "UDI-DI" table
 * columns, catalogue numbers from "REF" fields. Their shape (prefix +
 * digits) then finds every other occurrence.
 */
function learnIdentifierExamples(ctx: CheckContext): { refs: string[]; udis: string[] } {
  const refs = new Set<string>();
  const udis = new Set<string>();
  for (const doc of ctx.documents) {
    const { lines } = documentLines(doc);
    lines.forEach((line, index) => {
      for (const m of line.matchAll(/\(01\)\s*([A-Z0-9][A-Z0-9-]{6,}?)(?=\(|\s|$)/g)) udis.add(normalizeIdentifier(m[1]!));
      for (const m of line.matchAll(/\bREF\]?\s*:?\s+([A-Z][A-Z0-9]*-[A-Z0-9-]*\d)\b/g)) refs.add(normalizeIdentifier(m[1]!));
      if (/^\[?REF\]?$/.test(line)) {
        const next = lines[index + 1] ?? "";
        if (/^[A-Z][A-Z0-9]*-[A-Z0-9-]*\d$/.test(next)) refs.add(normalizeIdentifier(next));
      }
    });
  }
  // A Basic UDI-DI is not a UDI-DI.
  for (const basic of ctx.scope.basicUdiDis) udis.delete(normalizeIdentifier(basic));
  return { refs: [...refs], udis: [...udis] };
}

function refUdiPairs(doc: CheckDocument, refPattern: RegExp, udiPattern: RegExp): { pairs: Pair[]; refs: Map<string, number> } {
  const view = documentLines(doc);
  const pairs: Pair[] = [];
  const refs = new Map<string, number>();
  let currentRef: string | null = null;
  let currentSection: string | null = null;
  view.lines.forEach((line, index) => {
    const section = view.sectionAt(index)?.number ?? null;
    if (section !== currentSection) {
      currentSection = section;
      currentRef = null;
    }
    const lineRefs = [...line.matchAll(new RegExp(refPattern.source, "g"))].map((m) => m[0]);
    for (const ref of lineRefs) if (!refs.has(ref)) refs.set(ref, index);
    if (lineRefs.length === 1) currentRef = lineRefs[0]!;
    else if (lineRefs.length > 1) currentRef = null;
    const udis = [...line.matchAll(new RegExp(udiPattern.source, "g"))].map((m) => m[0]);
    if (udis.length === 1 && currentRef && lineRefs.length <= 1) pairs.push({ doc, ref: currentRef, udi: udis[0]!, line: index });
  });
  return { pairs, refs };
}

export function checkUdiDis(ctx: CheckContext): CheckRunResult {
  const scopeVariants = ctx.scope.variants.filter((v) => v.catalogueNumber && v.udiDi);
  const variantDoc = docBySlot(ctx, "udi_register") ?? docBySlot(ctx, "device_description");
  const learned = learnIdentifierExamples(ctx);
  const refPattern = familyPattern(
    [...scopeVariants.map((v) => normalizeIdentifier(v.catalogueNumber)), ...learned.refs],
    /\b(?!)/g
  );
  const udiPattern = familyPattern([...scopeVariants.map((v) => normalizeIdentifier(v.udiDi)), ...learned.udis], /\b\d{14}\b/g);
  const scanned = ctx.documents.map((doc) => ({ doc, ...refUdiPairs(doc, refPattern, udiPattern) }));

  // Reference mapping: the scope's variants, else the variant table.
  const tablePairs = variantDoc ? scanned.find((s) => s.doc.versionId === variantDoc.versionId)?.pairs ?? [] : [];
  const reference = new Map<string, string>(
    scopeVariants.length
      ? scopeVariants.map((v) => [normalizeIdentifier(v.catalogueNumber), normalizeIdentifier(v.udiDi)])
      : tablePairs.map((p) => [p.ref, p.udi])
  );
  if (reference.size === 0) return { checkId: "C-02", findings: [], skipped: "No variant list in the scope or the device description." };

  const findings: FindingDraft[] = [];
  // 1. A REF paired with the wrong UDI-DI (e.g. a label carrier).
  for (const { doc, pairs } of scanned) {
    const wrong = pairs.filter((p) => reference.has(p.ref) && reference.get(p.ref) !== p.udi);
    const byRef = new Map<string, Pair[]>();
    for (const p of wrong) byRef.set(p.ref, [...(byRef.get(p.ref) ?? []), p]);
    for (const [ref, list] of byRef) {
      const expected = reference.get(ref)!;
      const tableRow = tablePairs.find((p) => p.ref === ref);
      findings.push(
        finding({
          checkId: "C-02",
          severity: "high",
          kind: "inconsistent",
          fieldType: "udi_di",
          subjectKey: `${doc.docNumber ?? doc.filename}:${ref}`,
          title: `${doc.docNumber ?? doc.filename}: ${ref} carries UDI-DI ${list[0]!.udi}; the variant list gives ${expected}`,
          message: `In ${docLabel(doc)} the ${ref} configuration is paired with UDI-DI '${list[0]!.udi}', which belongs to ${[...reference.entries()].find(([, udi]) => udi === list[0]!.udi)?.[0] ?? "another configuration"}. The variant list assigns '${expected}' to ${ref}.`,
          referenceValue: `${ref} → ${expected}`,
          citations: [
            ...list.map((p) => citeLine(doc, p.line, "deviation", { value: `${ref} → ${p.udi}` })),
            ...(tableRow ? [citeLine(tableRow.doc, tableRow.line, "reference", { value: `${ref} → ${expected}` })] : []),
          ],
          catalogueRefs: ["T-1.1(l)", "G-20.2(g)"],
        })
      );
    }
  }

  // 2. A variant in the variant table that no label, IFU or DoC mentions.
  const consumers = docsInSlots(ctx, ["labels", "ifu", "eu_doc"]);
  if (variantDoc && consumers.length > 0) {
    const table = scanned.find((s) => s.doc.versionId === variantDoc.versionId)!;
    for (const pair of table.pairs) {
      const missingFrom = consumers.filter((doc) => !scanned.find((s) => s.doc.versionId === doc.versionId)!.refs.has(pair.ref));
      if (missingFrom.length < consumers.length) continue;
      const inScope = reference.has(pair.ref);
      findings.push(
        finding({
          checkId: "C-02",
          severity: "medium",
          kind: "inconsistent",
          fieldType: "variant_list",
          subjectKey: pair.ref,
          title: `${pair.ref} is in the variant table but on no label, IFU or DoC`,
          message: `${docLabel(variantDoc)} lists ${pair.ref} (UDI-DI ${pair.udi})${inScope ? "" : ", which is not among the scope's variants"}. ${missingFrom.map((d) => d.docNumber ?? d.filename).join(", ")} do not mention it. Either the configuration is placed on the market and its label, IFU and DoC entries are missing, or it should come out of the variant table.`,
          referenceValue: [...reference.keys()].join(", "),
          citations: [
            citeLine(variantDoc, pair.line, "deviation", { value: pair.ref }),
            ...missingFrom.flatMap((doc) => {
              const refs = scanned.find((s) => s.doc.versionId === doc.versionId)!.refs;
              const first = [...refs.values()][0];
              return first != null ? [citeLine(doc, first, "reference", { value: [...refs.keys()].join(", ") })] : [];
            }),
          ],
          catalogueRefs: ["T-1.1(l)"],
        })
      );
    }
  }
  return { checkId: "C-02", findings, skipped: null };
}

// ── C-03 ────────────────────────────────────────────────────────────────

export function checkTradeName(ctx: CheckContext): CheckRunResult {
  const tradeName = ctx.scope.tradeName.trim();
  if (!tradeName) return { checkId: "C-03", findings: [], skipped: "The scope has no trade name." };
  const brand = tradeName.split(/\s+/)[0]!;
  const canonical = (value: string) => value.normalize("NFKC").replace(/\s+/g, " ").trim().toLowerCase();
  const pattern = new RegExp(`\\b${escape(brand)}\\b[^;,.|()\\n]*`, "g");
  // Other products named on purpose: previous generations and accessories (Annex II 1.2, Art. 32(2)(c)).
  const otherProduct = /\b(replaces?|replaced|previous|earlier|predecessor|former|generation|instrument set|accessor(?:y|ies))\b/i;
  const found = occurrences(ctx, (line) =>
    otherProduct.test(line)
      ? []
      : [...line.matchAll(pattern)]
      .map((m) => m[0].split(/\s+(?:is|are|was|for|in|with|by|from|–|-)\s+/i)[0]!.trim())
      .filter((name) => name.split(/\s+/).length >= 3)
  );
  const isCorrect = (value: string) => canonical(value).startsWith(canonical(tradeName)) || canonical(tradeName).startsWith(canonical(value));
  const findings = perDocumentDeviations(found, isCorrect, (doc, wrong, reference) => {
    const names = [...new Set(wrong.map((o) => o.value))];
    return finding({
      checkId: "C-03",
      severity: "medium",
      kind: "inconsistent",
      fieldType: "trade_name",
      subjectKey: doc.docNumber ?? doc.filename,
      title: `${doc.docNumber ?? doc.filename} names the device ${quoteList(names)}`,
      message: `${docLabel(doc)} calls the device ${quoteList(names)}. The scope and the other documents use '${tradeName}'. The trade name must be the same on the DoC, labels, IFU and SSP.`,
      referenceValue: tradeName,
      citations: [...wrong.map((o) => citeLine(o.doc, o.line, "deviation", { value: o.value })), ...(reference ? [reference] : [])],
      catalogueRefs: ["T-1.1(a)", "G-20.2(a)", "LA-DoC"],
    });
  });
  return { checkId: "C-03", findings, skipped: null };
}

// ── C-04 ────────────────────────────────────────────────────────────────

const ruleOf = (text: string) => /Rule\s+(\d+(?:\s*\([a-z]\))?)/i.exec(text)?.[1]?.replace(/\s+/g, "") ?? null;

export function checkClassification(ctx: CheckContext): CheckRunResult {
  const expectedClass = ctx.scope.deviceClass;
  const expectedRule = ruleOf(ctx.scope.classificationRule);
  if (!expectedClass) return { checkId: "C-04", findings: [], skipped: "The scope has no class." };
  const classPattern = ctx.scope.product === "md" ? /\bClass\s+(III|IIb|IIa|Is|Im|Ir|I)\b(?!\s+or\b)/g : /\bClass\s+([A-D])\b(?!\s+or\b)/g;
  // FDA classes (I–III) in US submission documents are not the EU class.
  const classes = occurrences(ctx, (line) => [...line.matchAll(classPattern)].map((m) => m[1]!)).filter((o) => !o.doc.slots.every((slot) => slot.startsWith("us_")));
  // Only rules tied to Annex VIII ("Annex VIII, Rule 3(a)"), not "Rule 1 and Rule 2 do not apply".
  const rules = occurrences(ctx, (line) =>
    [...line.matchAll(/Annex VIII[,;]?\s*(?:Rule|rule)\s+(\d+(?:\s*\([a-z]\))?)/g)].map((m) => m[1]!.replace(/\s+/g, ""))
  );
  const findings: FindingDraft[] = [
    ...perDocumentDeviations(classes, (value) => value === expectedClass, (doc, wrong, reference) =>
      finding({
        checkId: "C-04",
        severity: "high",
        kind: "inconsistent",
        fieldType: "class",
        subjectKey: doc.docNumber ?? doc.filename,
        title: `${doc.docNumber ?? doc.filename} states Class ${wrong[0]!.value}; the device is Class ${expectedClass}`,
        message: `${docLabel(doc)} states 'Class ${wrong[0]!.value}'. The scope and the classification rationale give Class ${expectedClass}${ctx.scope.classificationRule ? ` (${ctx.scope.classificationRule})` : ""}.`,
        referenceValue: `Class ${expectedClass}`,
        citations: [...wrong.map((o) => citeLine(o.doc, o.line, "deviation", { value: `Class ${o.value}` })), ...(reference ? [reference] : [])],
        catalogueRefs: ["T-1.1(f)", "LA-AVIII"],
      })
    ),
  ];
  if (expectedRule) {
    findings.push(
      ...perDocumentDeviations(rules, (value) => value === expectedRule, (doc, wrong, reference) =>
        finding({
          checkId: "C-04",
          severity: "high",
          kind: "inconsistent",
          fieldType: "classification_rule",
          subjectKey: doc.docNumber ?? doc.filename,
          title: `${doc.docNumber ?? doc.filename} cites Rule ${wrong[0]!.value}; the classification rule is Rule ${expectedRule}`,
          message: `${docLabel(doc)} cites Annex VIII, Rule ${wrong[0]!.value}. The scope and the classification rationale apply Rule ${expectedRule}.`,
          referenceValue: `Annex VIII, Rule ${expectedRule}`,
          citations: [...wrong.map((o) => citeLine(o.doc, o.line, "deviation", { value: `Rule ${o.value}` })), ...(reference ? [reference] : [])],
          catalogueRefs: ["T-1.1(f)", "LA-AVIII"],
        })
      )
    );
  }
  return { checkId: "C-04", findings, skipped: null };
}

// ── C-15 ────────────────────────────────────────────────────────────────

export function checkNotifiedBody(ctx: CheckContext): CheckRunResult {
  const nb = ctx.scope.nbNumber.trim();
  const certificates = ctx.scope.certificateNumbers.map(normalizeIdentifier).filter(Boolean);
  if (!nb && certificates.length === 0) {
    return { checkId: "C-15", findings: [], skipped: "The scope has no notified body number or certificate." };
  }
  const findings: FindingDraft[] = [];
  if (nb) {
    const nbNumbers = occurrences(ctx, (line) => [
      ...[...line.matchAll(/\bNB\s*(?:no\.?|number)?\s*:?\s*(\d{4})\b/gi)].map((m) => m[1]!),
      ...[...line.matchAll(/notified body(?: number| no\.?)?\s*:?\s*(\d{4})\b/gi)].map((m) => m[1]!),
    ]);
    findings.push(
      ...perDocumentDeviations(nbNumbers, (value) => value === nb, (doc, wrong, reference) =>
        finding({
          checkId: "C-15",
          severity: "high",
          kind: "inconsistent",
          fieldType: "nb_number",
          subjectKey: doc.docNumber ?? doc.filename,
          title: `${doc.docNumber ?? doc.filename} gives notified body ${wrong[0]!.value}; the notified body is ${nb}`,
          message: `${docLabel(doc)} names notified body number ${quoteList([...new Set(wrong.map((o) => o.value))])}. The scope${reference ? ` and ${reference.docNumber}` : ""} give NB ${nb}.`,
          referenceValue: `NB ${nb}`,
          citations: [...wrong.map((o) => citeLine(o.doc, o.line, "deviation", { value: `NB ${o.value}` })), ...(reference ? [reference] : [])],
          catalogueRefs: ["LA-DoC", "LA-NB-CERT"],
        })
      )
    );
    const ceMarks = occurrences(ctx, (line) => [...line.matchAll(/\bCE\s*(\d{4})\b/g)].map((m) => m[1]!));
    const ceReference = referenceCitation(nbNumbers, (o) => o.value === nb);
    const ceWrong = ceMarks.filter((o) => o.value !== nb);
    const byDoc = new Map<string, typeof ceWrong>();
    for (const o of ceWrong) byDoc.set(o.doc.versionId, [...(byDoc.get(o.doc.versionId) ?? []), o]);
    for (const wrong of byDoc.values()) {
      const doc = wrong[0]!.doc;
      findings.push(
        finding({
          checkId: "C-15",
          severity: "high",
          kind: "inconsistent",
          fieldType: "ce_mark",
          subjectKey: doc.docNumber ?? doc.filename,
          title: `${doc.docNumber ?? doc.filename} shows 'CE ${wrong[0]!.value}'; the notified body is ${nb}`,
          message: `The CE marking in ${docLabel(doc)} carries notified body number ${wrong[0]!.value}. It must carry the number of the notified body that certifies the device, ${nb}.`,
          referenceValue: `CE ${nb}`,
          citations: [...wrong.map((o) => citeLine(o.doc, o.line, "deviation", { value: `CE ${o.value}` })), ...(ceReference ? [ceReference] : [])],
          catalogueRefs: ["G-20.2(e)", "LA-NB-CERT"],
        })
      );
    }
  }
  if (certificates.length > 0) {
    const found = occurrences(ctx, (line) => [...new Set(certificates.flatMap((ref) => similarTokens(line, ref)))]);
    findings.push(
      ...perDocumentDeviations(found, (value) => certificates.includes(value), (doc, wrong, reference) =>
        finding({
          checkId: "C-15",
          severity: "high",
          kind: "inconsistent",
          fieldType: "certificate_number",
          subjectKey: doc.docNumber ?? doc.filename,
          title: `${doc.docNumber ?? doc.filename} cites certificate ${wrong[0]!.value}; the certificate is ${certificates[0]}`,
          message: `${docLabel(doc)} cites certificate ${quoteList([...new Set(wrong.map((o) => o.value))])}. The scope${reference ? ` and ${reference.docNumber}` : ""} give '${certificates.join("', '")}': ${describeDifference(wrong[0]!.value, certificates[0]!)}.`,
          referenceValue: certificates.join(", "),
          citations: [...wrong.map((o) => citeLine(o.doc, o.line, "deviation", { value: o.value })), ...(reference ? [reference] : [])],
          catalogueRefs: ["LA-DoC", "LA-NB-CERT"],
        })
      )
    );
  }
  return { checkId: "C-15", findings, skipped: null };
}
