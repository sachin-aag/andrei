import { docsInSlots, finding, quoteList } from "@/lib/dossier/engine/checks/helpers";
import { parseNumber } from "@/lib/dossier/engine/normalize";
import { citeLine, docLabel, documentLines, normalizeSpace } from "@/lib/dossier/engine/text";
import type { CheckContext, CheckDocument, CheckRunResult, Citation, FindingDraft } from "@/lib/dossier/engine/types";

/**
 * US (FDA) checks for IVDs (plan 2, P12–P13). All are extract-then-rule:
 * values are read from labelled cells, headings and table rows, then
 * compared with the confirmed scope or the source report. Paraphrased
 * indications or claims written in prose are a known limit (an LLM pass
 * would be needed to equate them).
 */

const US_SUBMISSION_SLOTS = ["us_cover_letter", "us_510k_summary", "us_se_comparison", "us_indications_form", "us_truthful_accurate"];

type Hit = { doc: CheckDocument; line: number; value: string };

/** The value of a labelled cell: "Label: value" on the line, or the next line (Word table). */
function labelled(doc: CheckDocument, label: RegExp, value: RegExp): Hit[] {
  const { lines } = documentLines(doc);
  const out: Hit[] = [];
  lines.forEach((line, index) => {
    if (!label.test(line)) return;
    const inline = line.replace(label, "");
    const sameLine = value.exec(inline);
    if (sameLine) {
      out.push({ doc, line: index, value: sameLine[1] ?? sameLine[0] });
      return;
    }
    const next = lines[index + 1] ?? "";
    const nextMatch = value.exec(next);
    if (nextMatch && !label.test(next)) out.push({ doc, line: index + 1, value: nextMatch[1] ?? nextMatch[0] });
  });
  return out;
}

function referenceCite(hits: Hit[], isRight: (h: Hit) => boolean, exclude: string): Citation[] {
  const right = hits.find((h) => isRight(h) && h.doc.versionId !== exclude);
  return right ? [citeLine(right.doc, right.line, "reference", { value: right.value })] : [];
}

// ── US-02: predicate identical everywhere ───────────────────────────────

const FDA_NUMBER = /\b(K|DEN|P)\s?(\d{6})\b/g;

export function checkPredicate(ctx: CheckContext): CheckRunResult {
  const predicates = new Set(ctx.scope.us.predicates.map((p) => p.submissionNumber).filter(Boolean));
  if (predicates.size === 0) return { checkId: "US-02", findings: [], skipped: "The scope names no predicate device." };
  const own = ctx.scope.us.submissionNumber;
  const hits: Hit[] = [];
  for (const doc of docsInSlots(ctx, US_SUBMISSION_SLOTS)) {
    documentLines(doc).lines.forEach((line, index) => {
      // Form 3881's own-number field is the subject device, not a predicate.
      if (/510\(k\) number \(if known\)/i.test(line)) return;
      for (const m of line.matchAll(FDA_NUMBER)) {
        const value = `${m[1]}${m[2]}`;
        if (value !== own) hits.push({ doc, line: index, value });
      }
    });
  }
  const byDoc = new Map<string, Hit[]>();
  for (const hit of hits.filter((h) => !predicates.has(h.value))) byDoc.set(hit.doc.versionId, [...(byDoc.get(hit.doc.versionId) ?? []), hit]);
  const expected = [...predicates].join(", ");
  const findings = [...byDoc.values()].map((wrong) => {
    const doc = wrong[0]!.doc;
    const values = [...new Set(wrong.map((h) => h.value))];
    return finding({
      checkId: "US-02",
      severity: "high",
      kind: "inconsistent",
      fieldType: "predicate",
      subjectKey: doc.docNumber ?? doc.filename,
      title: `${doc.docNumber ?? doc.filename} names predicate ${values.join(", ")}; the scope gives ${expected}`,
      message: `${docLabel(doc)} cites ${quoteList(values)} as the predicate. The scope${hits.some((h) => predicates.has(h.value)) ? " and the other submission documents" : ""} give ${expected}. The predicate must be the same in the 510(k) summary, the SE comparison and the cover letter (21 CFR 807.92(a)(3)).`,
      referenceValue: expected,
      citations: [...wrong.map((h) => citeLine(h.doc, h.line, "deviation", { value: h.value })), ...referenceCite(hits, (h) => predicates.has(h.value), doc.versionId)],
      catalogueRefs: ["us:807.92(a)(3)", "us:807.87(f)"],
    });
  });
  return { checkId: "US-02", findings, skipped: null };
}

// ── US-03: product code, regulation number, class ──────────────────────

export function checkUsClassification(ctx: CheckContext): CheckRunResult {
  const us = ctx.scope.us;
  const fields = [
    { key: "product_code", label: "product code", expected: us.productCode, find: (doc: CheckDocument) => labelled(doc, /\bproduct code\b:?/i, /\b([A-Z]{3})\b/) },
    { key: "regulation", label: "regulation number", expected: us.regulationNumber, find: (doc: CheckDocument) => labelled(doc, /\b(classification )?regulation( number)?\b:?/i, /(\d{3}\.\d{1,4})\b/) },
    { key: "class", label: "class", expected: us.deviceClass ?? "", find: (doc: CheckDocument) => labelled(doc, /\b(device|regulatory) class\b:?/i, /\b(?:Class\s+)?(I{1,3})\b/) },
  ].filter((f) => f.expected);
  if (fields.length === 0) return { checkId: "US-03", findings: [], skipped: "The scope gives no product code, regulation or class." };
  const findings: FindingDraft[] = [];
  const docs = docsInSlots(ctx, US_SUBMISSION_SLOTS);
  for (const field of fields) {
    const hits = docs.flatMap(field.find);
    const byDoc = new Map<string, Hit[]>();
    for (const hit of hits.filter((h) => h.value !== field.expected)) byDoc.set(hit.doc.versionId, [...(byDoc.get(hit.doc.versionId) ?? []), hit]);
    for (const wrong of byDoc.values()) {
      const doc = wrong[0]!.doc;
      const shown = field.key === "regulation" ? `21 CFR ${wrong[0]!.value}` : field.key === "class" ? `Class ${wrong[0]!.value}` : wrong[0]!.value;
      const expectedShown = field.key === "regulation" ? `21 CFR ${field.expected}` : field.key === "class" ? `Class ${field.expected}` : field.expected;
      findings.push(
        finding({
          checkId: "US-03",
          severity: "high",
          kind: "inconsistent",
          fieldType: `us_${field.key}`,
          subjectKey: `${field.key}:${doc.docNumber ?? doc.filename}`,
          title: `${doc.docNumber ?? doc.filename} gives ${field.label} ${shown}; the scope gives ${expectedShown}`,
          message: `${docLabel(doc)} gives the ${field.label} as ${shown}. The scope${hits.some((h) => h.value === field.expected) ? " and the other submission documents" : ""} give ${expectedShown}. The classification must agree across the submission (21 CFR 807.87(c)).`,
          referenceValue: expectedShown,
          citations: [...wrong.map((h) => citeLine(h.doc, h.line, "deviation", { value: h.value })), ...referenceCite(hits, (h) => h.value === field.expected, doc.versionId)],
          catalogueRefs: ["us:807.87(c)"],
        })
      );
    }
  }
  return { checkId: "US-03", findings, skipped: null };
}

// ── US-01: indications for use across Form 3881, summary, labelling ────

const INDICATION_HEADING = /^(indications? for use|intended use|intended use\s*\/\s*indications? for use|intended purpose)$/i;

function indicationParagraph(doc: CheckDocument): { text: string; line: number } | null {
  const view = documentLines(doc);
  const section = view.sections.find((s) => INDICATION_HEADING.test(s.title));
  if (!section) return null;
  const body = view.lines.slice(section.start + 1, section.end).map((l) => l.trim()).filter(Boolean);
  if (body.length === 0) return null;
  return { text: body.join(" "), line: section.start + 1 };
}

const words = (text: string) => normalizeSpace(text).replace(/[.;]+$/, "").split(" ");

/** Phrases one text adds to and leaves out of another (word LCS). */
export function phraseDiff(reference: string, other: string): { added: string[]; removed: string[] } {
  const a = words(reference);
  const b = words(other);
  const key = (w: string) => w.toLowerCase().replace(/[,.;:]$/, "");
  const dp: number[][] = Array.from({ length: a.length + 1 }, () => new Array<number>(b.length + 1).fill(0));
  for (let i = a.length - 1; i >= 0; i -= 1) for (let j = b.length - 1; j >= 0; j -= 1) dp[i]![j] = key(a[i]!) === key(b[j]!) ? dp[i + 1]![j + 1]! + 1 : Math.max(dp[i + 1]![j]!, dp[i]![j + 1]!);
  const added: string[] = [];
  const removed: string[] = [];
  let i = 0;
  let j = 0;
  let addRun: string[] = [];
  let removeRun: string[] = [];
  const flush = () => {
    if (addRun.length) added.push(addRun.join(" "));
    if (removeRun.length) removed.push(removeRun.join(" "));
    addRun = [];
    removeRun = [];
  };
  while (i < a.length || j < b.length) {
    if (i < a.length && j < b.length && key(a[i]!) === key(b[j]!)) {
      flush();
      i += 1;
      j += 1;
    } else if (j < b.length && (i >= a.length || dp[i]![j + 1]! >= dp[i + 1]![j]!)) {
      addRun.push(b[j]!);
      j += 1;
    } else {
      removeRun.push(a[i]!);
      i += 1;
    }
  }
  flush();
  return { added, removed };
}

/** The labelling rule for the intended use: 809.10(b)(2) is the IVD package insert; a device's is 801.109(c) (Rx) or 801.5 (adequate directions, OTC). */
function labellingRef(ctx: CheckContext): string {
  if (ctx.scope.product !== "md") return "us:809.10(b)(2)";
  return ctx.scope.us.useType === "otc" ? "us:801.5" : "us:801.109(c)";
}

export function checkIndicationsForUse(ctx: CheckContext): CheckRunResult {
  const form = docsInSlots(ctx, ["us_indications_form"])[0];
  const formText = form ? indicationParagraph(form) : null;
  const reference = ctx.scope.us.indicationsForUse.trim() || formText?.text || "";
  if (!reference) return { checkId: "US-01", findings: [], skipped: "No indications for use in the scope or on Form 3881." };
  const source = ctx.scope.us.indicationsForUse.trim() ? "the scope (Form 3881)" : `${form!.docNumber ?? form!.filename} (Form 3881)`;
  const findings: FindingDraft[] = [];
  for (const doc of docsInSlots(ctx, ["us_indications_form", "us_510k_summary", "ifu", "intended_purpose"])) {
    const found = indicationParagraph(doc);
    if (!found) continue;
    const { added, removed } = phraseDiff(reference, found.text);
    if (added.length === 0 && removed.length === 0) continue;
    const parts = [added.length ? `adds ${quoteList(added)}` : "", removed.length ? `leaves out ${quoteList(removed)}` : ""].filter(Boolean);
    findings.push(
      finding({
        checkId: "US-01",
        severity: "high",
        kind: "inconsistent",
        fieldType: "indications_for_use",
        subjectKey: doc.docNumber ?? doc.filename,
        title: `${doc.docNumber ?? doc.filename}: the indications for use differ from Form 3881`,
        message: `Compared with ${source}, ${docLabel(doc)} ${parts.join(" and ")}. FDA expects the indications for use to read the same on Form 3881, in the 510(k) summary and in the labelling.`,
        referenceValue: reference,
        citations: [
          citeLine(doc, found.line, "deviation", { quote: found.text }),
          ...(form && formText && form.versionId !== doc.versionId ? [citeLine(form, formText.line, "reference", { quote: formText.text })] : []),
        ],
        catalogueRefs: ["us:IFU-3881", doc.slots.includes("us_510k_summary") ? "us:807.92(a)(5)" : labellingRef(ctx)],
      })
    );
  }
  return { checkId: "US-01", findings, skipped: null };
}

// ── US-04: 21 CFR 809.10(b) elements in the package insert ─────────────

const INSERT_ELEMENTS: { ref: string; label: string; heading: RegExp; exclude?: RegExp; anyLine?: RegExp }[] = [
  { ref: "809.10(b)(2)", label: "Intended use", heading: /intended use|indications? for use/i },
  { ref: "809.10(b)(3)", label: "Summary and explanation of the test", heading: /summary and explanation|explanation of the test|background/i },
  { ref: "809.10(b)(4)", label: "Principles of the procedure", heading: /principle/i },
  { ref: "809.10(b)(5)", label: "Reagents", heading: /reagents?|kit contents|materials provided/i },
  { ref: "809.10(b)(5)(ii)", label: "Warnings and precautions", heading: /warning|precaution/i },
  { ref: "809.10(b)(5)(iv)", label: "Storage instructions", heading: /storage|stability/i },
  { ref: "809.10(b)(7)", label: "Specimen collection and preparation", heading: /specimen|sample collection/i },
  { ref: "809.10(b)(8)", label: "Procedure", heading: /procedure|test method/i, exclude: /principle|limitation/i },
  { ref: "809.10(b)(9)", label: "Results", heading: /results|interpretation/i },
  { ref: "809.10(b)(10)", label: "Limitations of the procedure", heading: /limitation/i },
  { ref: "809.10(b)(11)", label: "Expected values", heading: /expected values?|reference (range|interval)/i },
  { ref: "809.10(b)(12)", label: "Specific performance characteristics", heading: /performance/i },
  { ref: "809.10(b)(14)", label: "Manufacturer name and place of business", heading: /manufacturer/i, anyLine: /\b(manufactured by|manufacturer)\b/i },
  { ref: "809.10(b)(15)", label: "Date of issuance of the latest revision", heading: /revision|date of issu/i, anyLine: /\b(date of (issuance|issue|revision)|revised)\b/i },
];

export function checkPackageInsertElements(ctx: CheckContext): CheckRunResult {
  const inserts = docsInSlots(ctx, ["ifu"]);
  if (inserts.length === 0) return { checkId: "US-04", findings: [], skipped: "No package insert (IFU) in the dossier." };
  const findings: FindingDraft[] = [];
  for (const doc of inserts) {
    const view = documentLines(doc);
    const titles = view.sections.map((s) => s.title);
    for (const element of INSERT_ELEMENTS) {
      const present =
        titles.some((t) => element.heading.test(t) && !element.exclude?.test(t)) || (element.anyLine ? view.lines.some((l) => element.anyLine!.test(l)) : false);
      if (present) continue;
      findings.push(
        finding({
          checkId: "US-04",
          severity: "medium",
          kind: "missing",
          fieldType: "package_insert_element",
          subjectKey: `${doc.docNumber ?? doc.filename}:${element.ref}`,
          title: `${doc.docNumber ?? doc.filename} has no ${element.label.toLowerCase()} section`,
          message: `21 CFR ${element.ref} requires the package insert to give the ${element.label.toLowerCase()}. ${docLabel(doc)} has no section for it (headings searched: ${titles.join("; ") || "none"}).`,
          referenceValue: element.label,
          citations: [citeLine(doc, view.sections[0]?.start ?? 0, "context")],
          catalogueRefs: [`us:${element.ref}`],
        })
      );
    }
  }
  return { checkId: "US-04", findings, skipped: null };
}

// ── US-06: performance claims vs the study reports ──────────────────────

type Claim = { analyte: string; metric: "sensitivity" | "specificity" | "lod"; value: number; text: string; line: number };

const ANALYTE = (cell: string): string | null => {
  if (/^(CT|C\.?\s?trachomatis|Chlamydia trachomatis)$/i.test(cell)) return "CT";
  if (/^(NG|N\.?\s?gonorrhoeae|Neisseria gonorrhoeae)$/i.test(cell)) return "NG";
  return null;
};
const METRIC = (cell: string): Claim["metric"] | null =>
  /sensitivity|\bPPA\b/i.test(cell) ? "sensitivity" : /specificity|\bNPA\b/i.test(cell) ? "specificity" : /limit of detection|\bLoD\b/i.test(cell) ? "lod" : null;
const METRIC_LABEL: Record<Claim["metric"], string> = { sensitivity: "clinical sensitivity", specificity: "clinical specificity", lod: "limit of detection" };
const valueOf = (cell: string) => {
  const m = /(\d+(?:\.\d+)?)\s*(%|copies\/mL|cp\/mL|CFU\/mL|IFU\/mL)/i.exec(cell);
  return m ? parseNumber(m[1]!) : null;
};

/** Claims from Word tables (one cell per line) and "Limit of detection: CT 50 copies/mL" lines. */
export function performanceClaims(doc: CheckDocument): Claim[] {
  const { lines } = documentLines(doc);
  const claims: Claim[] = [];
  for (let i = 0; i < lines.length; i += 1) {
    // Table: "Analyte" | metric headers… then rows "CT" | values…
    if (/^(analyte|target|organism)$/i.test(lines[i]!)) {
      const headers: (Claim["metric"] | null)[] = [];
      let j = i + 1;
      while (j < lines.length && METRIC(lines[j]!) && !ANALYTE(lines[j]!)) headers.push(METRIC(lines[j++]!));
      if (headers.length === 0) continue;
      while (j < lines.length && ANALYTE(lines[j]!)) {
        const analyte = ANALYTE(lines[j]!)!;
        headers.forEach((metric, k) => {
          const cellIndex = j + 1 + k;
          const value = valueOf(lines[cellIndex] ?? "");
          if (metric && value != null) claims.push({ analyte, metric, value, text: lines[cellIndex]!, line: cellIndex });
        });
        j += headers.length + 1;
      }
      i = j - 1;
      continue;
    }
    // Comparison table row: "Limit of detection (CT)" | subject value | predicate value.
    const labelled = /^(.*?)\s*\((CT|NG)\)$/i.exec(lines[i]!);
    if (labelled && METRIC(labelled[1]!)) {
      const value = valueOf(lines[i + 1] ?? "");
      if (value != null) claims.push({ analyte: labelled[2]!.toUpperCase(), metric: METRIC(labelled[1]!)!, value, text: lines[i + 1]!, line: i + 1 });
      continue;
    }
    // Prose: "Limit of detection: CT 50 copies/mL; NG 60 copies/mL."
    const metric = METRIC(lines[i]!);
    if (metric) {
      for (const m of lines[i]!.matchAll(/\b(CT|NG)\s+(\d+(?:\.\d+)?)\s*(%|copies\/mL|cp\/mL)/g)) {
        claims.push({ analyte: m[1]!, metric, value: parseNumber(m[2]!)!, text: `${m[1]} ${m[2]} ${m[3]}`, line: i });
      }
    }
  }
  return claims;
}

export function checkPerformanceClaims(ctx: CheckContext): CheckRunResult {
  const sources = [...docsInSlots(ctx, ["clinical_performance"]), ...docsInSlots(ctx, ["analytical_performance"])];
  const reference = new Map<string, { claim: Claim; doc: CheckDocument }>();
  for (const doc of sources) {
    for (const claim of performanceClaims(doc)) {
      const key = `${claim.analyte}:${claim.metric}`;
      // Clinical metrics from the clinical report, LoD from the analytical report.
      const fits = claim.metric === "lod" ? doc.slots.includes("analytical_performance") : doc.slots.includes("clinical_performance");
      if (fits && !reference.has(key)) reference.set(key, { claim, doc });
    }
  }
  if (reference.size === 0) return { checkId: "US-06", findings: [], skipped: "No clinical or analytical study report with readable results." };
  const sourceIds = new Set(sources.map((d) => d.versionId));
  const findings: FindingDraft[] = [];
  for (const doc of docsInSlots(ctx, ["ifu", "us_510k_summary", "us_se_comparison"])) {
    if (sourceIds.has(doc.versionId)) continue;
    const wrong = performanceClaims(doc).filter((c) => {
      const ref = reference.get(`${c.analyte}:${c.metric}`);
      return ref && ref.claim.value !== c.value;
    });
    if (wrong.length === 0) continue;
    const described = wrong.map((c) => {
      const ref = reference.get(`${c.analyte}:${c.metric}`)!;
      return `${c.analyte} ${METRIC_LABEL[c.metric]} ${c.text} (${ref.doc.docNumber ?? ref.doc.filename}: ${ref.claim.text})`;
    });
    findings.push(
      finding({
        checkId: "US-06",
        severity: "high",
        kind: "inconsistent",
        fieldType: "performance_claim",
        subjectKey: doc.docNumber ?? doc.filename,
        title: `${doc.docNumber ?? doc.filename}: ${wrong.length === 1 ? "a performance claim differs" : `${wrong.length} performance claims differ`} from the study reports`,
        message: `${docLabel(doc)} states ${described.join("; ")}. Labelling and the 510(k) summary must report the performance the studies showed (21 CFR 809.10(b)(12), 807.92(b)).`,
        referenceValue: wrong.map((c) => `${c.analyte} ${METRIC_LABEL[c.metric]}: ${reference.get(`${c.analyte}:${c.metric}`)!.claim.text}`).join("; "),
        citations: [
          ...wrong.map((c) => citeLine(doc, c.line, "deviation", { value: c.text })),
          ...[...new Map(wrong.map((c) => [`${c.analyte}:${c.metric}`, reference.get(`${c.analyte}:${c.metric}`)!])).values()].map((ref) =>
            citeLine(ref.doc, ref.claim.line, "reference", { value: ref.claim.text })
          ),
        ],
        catalogueRefs: [doc.slots.includes("ifu") ? (ctx.scope.product === "md" ? labellingRef(ctx) : "us:809.10(b)(12)") : wrong.some((c) => c.metric === "lod") ? "us:807.92(b)(1)" : "us:807.92(b)(2)"],
      })
    );
  }
  return { checkId: "US-06", findings, skipped: null };
}

// ── US-07: prescription / OTC statements ───────────────────────────────

const RX_STATEMENT = /\bRx only\b|federal law restricts this device to sale by or on the order of/i;

export function checkRxOtc(ctx: CheckContext): CheckRunResult {
  const useType = ctx.scope.us.useType;
  if (!useType) return { checkId: "US-07", findings: [], skipped: "The scope does not say whether the device is prescription or OTC." };
  const findings: FindingDraft[] = [];
  const needsRx = useType === "rx" || useType === "both";
  for (const doc of docsInSlots(ctx, ["labels", "ifu"])) {
    const { lines } = documentLines(doc);
    const index = lines.findIndex((l) => RX_STATEMENT.test(l));
    if (needsRx && index < 0 && useType === "rx") {
      findings.push(
        finding({
          checkId: "US-07",
          severity: "high",
          kind: "missing",
          fieldType: "rx_statement",
          subjectKey: doc.docNumber ?? doc.filename,
          title: `${doc.docNumber ?? doc.filename} has no "Rx only" statement`,
          message: `The device is for prescription use, so ${docLabel(doc)} must bear "Rx only" or "Caution: Federal law restricts this device to sale by or on the order of a ___" (21 CFR 801.109(b)(1)). Neither appears.`,
          referenceValue: "Rx only",
          citations: [citeLine(doc, documentLines(doc).sections[0]?.start ?? 0, "context")],
          catalogueRefs: ["us:801.109(b)(1)"],
        })
      );
    }
    if (useType === "otc" && index >= 0) {
      findings.push(
        finding({
          checkId: "US-07",
          severity: "high",
          kind: "inconsistent",
          fieldType: "rx_statement",
          subjectKey: doc.docNumber ?? doc.filename,
          title: `${doc.docNumber ?? doc.filename} says "Rx only" for an over-the-counter device`,
          message: `The scope gives over-the-counter use, but ${docLabel(doc)} carries a prescription statement: "${lines[index]}".`,
          referenceValue: "Over-the-counter",
          citations: [citeLine(doc, index, "deviation")],
          catalogueRefs: [ctx.scope.product === "md" ? "us:801.5" : "us:809.10(b)-OTC"],
        })
      );
    }
  }
  // Form 3881's "Type of Use" boxes.
  for (const form of docsInSlots(ctx, ["us_indications_form"])) {
    const { lines } = documentLines(form);
    const box = (pattern: RegExp) => {
      const index = lines.findIndex((l) => pattern.test(l));
      return index < 0 ? null : { index, checked: /^\s*(☒|\[x\]|x\b|✓|✔)/i.test(lines[index]!) };
    };
    const rx = box(/prescription use/i);
    const otc = box(/over[- ]the[- ]counter use/i);
    if (!rx || !otc) continue;
    const expected = { rx: useType !== "otc", otc: useType !== "rx" };
    if (rx.checked === expected.rx && otc.checked === expected.otc) continue;
    const ticked = [rx.checked && "prescription", otc.checked && "over-the-counter"].filter(Boolean).join(" and ") || "neither box";
    findings.push(
      finding({
        checkId: "US-07",
        severity: "high",
        kind: "inconsistent",
        fieldType: "type_of_use",
        subjectKey: form.docNumber ?? form.filename,
        title: `${form.docNumber ?? form.filename} ticks ${ticked}; the scope gives ${useType === "both" ? "both" : useType === "rx" ? "prescription" : "over-the-counter"} use`,
        message: `Form 3881's type of use must match the labelling and the scope.`,
        referenceValue: useType,
        citations: [citeLine(form, rx.index, "deviation"), citeLine(form, otc.index, "deviation")],
        catalogueRefs: ["us:IFU-3881", "us:801.109(b)(1)"],
      })
    );
  }
  return { checkId: "US-07", findings, skipped: null };
}

// ── US-09: software documentation level and cybersecurity ──────────────

export function checkSoftwareDocumentation(ctx: CheckContext): CheckRunResult {
  if (!ctx.scope.flags.includes("software")) return { checkId: "US-09", findings: [], skipped: "Not a software device (scope flags)." };
  const docs = docsInSlots(ctx, ["us_software_cyber", "special_verification"]);
  if (docs.length === 0) return { checkId: "US-09", findings: [], skipped: "No software documentation in the dossier." };
  const findings: FindingDraft[] = [];
  const levels = docs.flatMap((doc) => labelled(doc, /\bdocumentation level\b:?/i, /\b(Basic|Enhanced)\b/i).map((h) => ({ ...h, value: h.value[0]!.toUpperCase() + h.value.slice(1).toLowerCase() })));
  const distinct = [...new Set(levels.map((l) => l.value))];
  if (levels.length === 0) {
    findings.push(
      finding({
        checkId: "US-09",
        severity: "medium",
        kind: "missing",
        fieldType: "software_documentation_level",
        subjectKey: "documentation_level",
        title: "The software documentation states no documentation level",
        message: `FDA's software guidance (2023) asks the submission to state Basic or Enhanced documentation and to justify it. ${docs.map(docLabel).join(", ")} state neither.`,
        referenceValue: "Basic or Enhanced",
        citations: docs.map((doc) => citeLine(doc, documentLines(doc).sections[0]?.start ?? 0, "context")),
        catalogueRefs: ["us:eSTAR-SW"],
      })
    );
  } else if (distinct.length > 1) {
    findings.push(
      finding({
        checkId: "US-09",
        severity: "high",
        kind: "inconsistent",
        fieldType: "software_documentation_level",
        subjectKey: "documentation_level",
        title: `The documentation level is given as ${distinct.join(" and ")}`,
        message: `The submission states ${distinct.map((l) => `${l} (${levels.filter((h) => h.value === l).map((h) => h.doc.docNumber ?? h.doc.filename).join(", ")})`).join(" and ")}. One level applies to the device.`,
        referenceValue: null,
        citations: levels.map((h) => citeLine(h.doc, h.line, "deviation", { value: h.value })),
        catalogueRefs: ["us:eSTAR-SW"],
      })
    );
  }
  const sbom = docs.some((doc) => documentLines(doc).lines.some((l) => /software bill of materials|\bSBOM\b/i.test(l)));
  if (!sbom) {
    findings.push(
      finding({
        checkId: "US-09",
        severity: "medium",
        kind: "missing",
        fieldType: "sbom",
        subjectKey: "sbom",
        title: "No software bill of materials (SBOM)",
        message: `A cyber device's submission includes an SBOM (FD&C Act 524B(b)(3)). ${docs.map(docLabel).join(", ")} do not mention one.`,
        referenceValue: "SBOM",
        citations: docs.map((doc) => citeLine(doc, documentLines(doc).sections[0]?.start ?? 0, "context")),
        catalogueRefs: ["us:524B"],
      })
    );
  }
  return { checkId: "US-09", findings, skipped: null };
}

