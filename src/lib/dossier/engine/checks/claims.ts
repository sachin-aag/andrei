import { docBySlot, docsInSlots, finding, majority } from "@/lib/dossier/engine/checks/helpers";
import {
  extractFamily,
  guardQuote,
  type IntendedPurposeExtract,
  type PerformanceExtract,
  type SpecimenExtract,
} from "@/lib/dossier/engine/extract/families";
import { canonicalUnit, decimalsOf, formatNumber, parseNumber, percentOf } from "@/lib/dossier/engine/normalize";
import { citeLine, docLabel, documentLines } from "@/lib/dossier/engine/text";
import type { CheckContext, CheckDocument, CheckRunResult, Citation, FindingDraft } from "@/lib/dossier/engine/types";

const NO_LLM = "Needs the AI model to read the documents; no model is configured.";
const uniqueDocs = (docs: CheckDocument[]) => [...new Map(docs.map((d) => [d.versionId, d])).values()];
const name = (doc: CheckDocument) => doc.docNumber ?? doc.filename;

/** Documents in the order a reviewer trusts them as a reference. */
const REFERENCE_ORDER = ["device_description", "intended_purpose", "ifu", "per", "pep", "eu_doc", "ssp"];
const byReferenceOrder = (a: CheckDocument, b: CheckDocument) => {
  const rank = (d: CheckDocument) => Math.min(...d.slots.map((s) => (REFERENCE_ORDER.indexOf(s) + 1 || 99)));
  return rank(a) - rank(b);
};

// ── C-05: intended purpose elements agree ──────────────────────────────

const FUNCTION_LABEL: Record<string, string> = {
  aid_in_diagnosis: "aid in the diagnosis",
  diagnosis: "diagnosis",
  screening: "screening",
  monitoring: "monitoring",
  prognosis: "prognosis",
  prediction: "prediction",
  companion_diagnostic: "companion diagnostic",
  other: "other",
};

export async function checkIntendedPurpose(ctx: CheckContext): Promise<CheckRunResult> {
  if (!ctx.llm) return { checkId: "C-05", findings: [], skipped: NO_LLM };
  const docs = uniqueDocs(docsInSlots(ctx, ["device_description", "intended_purpose", "ifu", "pep", "per", "ssp", "eu_doc"])).sort(byReferenceOrder);
  const extracts = (
    await Promise.all(docs.map(async (doc) => ({ doc, ip: await extractFamily(ctx, "intended_purpose", doc) })))
  ).filter((e): e is { doc: CheckDocument; ip: IntendedPurposeExtract } => Boolean(e.ip?.hasIntendedPurpose));
  const findings: FindingDraft[] = [];

  const element = <T,>(options: {
    field: string;
    label: string;
    /** "says {phrase} …" in the message. */
    phrase: string;
    value: (ip: IntendedPurposeExtract) => T | null;
    key?: (value: T) => string;
    show: (value: T) => string;
    quote: (ip: IntendedPurposeExtract) => string | null;
    include?: (doc: CheckDocument) => boolean;
    severity: FindingDraft["severity"];
    catalogue: string;
  }) => {
    const key = options.key ?? ((v: T) => String(v));
    const rows = extracts.filter((e) => (options.include ?? (() => true))(e.doc) && options.value(e.ip) != null);
    if (rows.length < 2) return;
    const reference = majority(rows, (r) => key(options.value(r.ip)!));
    if (!reference) return;
    const refKey = key(options.value(reference.ip)!);
    const agreeing = rows.filter((r) => key(options.value(r.ip)!) === refKey);
    if (agreeing.length < 2 || agreeing.length * 2 <= rows.length) return;
    for (const row of rows) {
      const value = options.value(row.ip)!;
      if (key(value) === refKey) continue;
      const deviation = guardQuote(row.doc, options.quote(row.ip), "deviation", options.show(value));
      if (!deviation) continue;
      const references = agreeing
        .slice(0, 2)
        .map((r) => guardQuote(r.doc, options.quote(r.ip), "reference", options.show(options.value(r.ip)!)))
        .filter((c): c is Citation => Boolean(c));
      findings.push(
        finding({
          checkId: "C-05",
          method: "llm",
          severity: options.severity,
          kind: "inconsistent",
          fieldType: `intended_purpose:${options.field}`,
          subjectKey: name(row.doc),
          title: `${name(row.doc)}: intended purpose ${options.label} is "${options.show(value)}"; ${agreeing.length} other documents say "${options.show(options.value(reference.ip)!)}"`,
          message: `The intended purpose in ${docLabel(row.doc)} ${options.phrase} "${deviation.quote}". ${agreeing.map((r) => name(r.doc)).join(", ")} say "${options.show(options.value(reference.ip)!)}". Every element of the intended purpose (Annex II 1.1(c)) must be the same in every document that states it.`,
          referenceValue: options.show(options.value(reference.ip)!),
          citations: [deviation, ...references],
          catalogueRefs: [options.catalogue, "G-20.4.1(c)"],
        })
      );
    }
  };

  element({
    field: "differentiation",
    label: "what is detected",
    phrase: "describes what is detected as",
    value: (ip) => ip.differentiates,
    show: (v) => (v ? "detection and differentiation" : "detection only, no differentiation"),
    quote: (ip) => ip.detectionQuote ?? ip.statementQuote,
    severity: "low",
    catalogue: "T-1.1(c)(i)",
  });
  element({
    field: "function",
    label: "function",
    phrase: "gives the function as",
    value: (ip) => (ip.functions.length ? [...ip.functions].sort() : null),
    key: (v) => v.join("+"),
    show: (v) => v.map((f) => FUNCTION_LABEL[f] ?? f).join(" and "),
    quote: (ip) => ip.functionQuote ?? ip.statementQuote,
    severity: "medium",
    catalogue: "T-1.1(c)(ii)",
  });
  // The SSP's target population is compared by C-08 (indications and population).
  element({
    field: "population_age",
    label: "testing population",
    phrase: "gives the testing population as",
    value: (ip) => ip.minimumAge,
    show: (v) => `aged ${v} years and older`,
    quote: (ip) => ip.populationQuote ?? ip.statementQuote,
    include: (doc) => !doc.slots.includes("ssp"),
    severity: "medium",
    catalogue: "T-1.1(c)(vii)",
  });
  return { checkId: "C-05", findings, skipped: null };
}

// ── C-06: specimen types agree with evidence ───────────────────────────

const SPECIMEN_LABEL = (type: string) => type.replace("first_void", "first-void").replace(/_/g, " ");

export async function checkSpecimens(ctx: CheckContext): Promise<CheckRunResult> {
  if (!ctx.llm) return { checkId: "C-06", findings: [], skipped: NO_LLM };
  const ifu = docBySlot(ctx, "ifu");
  if (!ifu) return { checkId: "C-06", findings: [], skipped: "No IFU in the dossier." };
  const docs = uniqueDocs([
    ifu,
    ...docsInSlots(ctx, ["device_description", "intended_purpose", "analytical_performance", "stability", "per", "clinical_performance", "ssp", "risk_management"]),
  ]);
  const extracts = (await Promise.all(docs.map(async (doc) => ({ doc, sp: await extractFamily(ctx, "specimens", doc) })))).filter(
    (e): e is { doc: CheckDocument; sp: SpecimenExtract } => Boolean(e.sp)
  );
  const statements = extracts.flatMap(({ doc, sp }) => sp.statements.map((s) => ({ ...s, doc })));
  const ofRole = (role: string, specimen: string, slots?: string[]) =>
    statements.filter((s) => s.role === role && s.specimen === specimen && (!slots || s.doc.slots.some((slot) => slots.includes(slot))));
  const analyticalSlots = ["analytical_performance", "stability"];
  const clinicalSlots = ["per", "clinical_performance"];
  const findings: FindingDraft[] = [];
  const cite = (s: (typeof statements)[number], role: Citation["role"]) => guardQuote(s.doc, s.quote, role, `${SPECIMEN_LABEL(s.specimen)}${s.detail ? `: ${s.detail}` : ""}`);

  // 1. Claimed specimens need analytical and clinical evidence, and must not be "not validated" elsewhere.
  const claimed = statements.filter((s) => s.role === "claimed_use" && s.doc.versionId === ifu.versionId);
  for (const specimen of [...new Set(claimed.map((s) => s.specimen))]) {
    if (specimen === "other") continue;
    const analytical = [...ofRole("analytical_evidence", specimen, analyticalSlots), ...ofRole("stability_evidence", specimen, analyticalSlots)];
    const clinical = ofRole("clinical_evidence", specimen, clinicalSlots);
    const notValidated = ofRole("not_validated", specimen).filter((s) => s.doc.versionId !== ifu.versionId);
    if ((analytical.length > 0 || clinical.length > 0) && notValidated.length === 0) continue;
    const claim = claimed.find((s) => s.specimen === specimen)!;
    const deviation = cite(claim, "deviation");
    if (!deviation) continue;
    const gaps = [
      analytical.length === 0 && "no analytical study covers it",
      clinical.length === 0 && "the clinical performance study did not include it",
      notValidated.length > 0 && `${[...new Set(notValidated.map((s) => name(s.doc)))].join(", ")} state${notValidated.length === 1 ? "s" : ""} it is not validated or not studied`,
    ].filter(Boolean);
    findings.push(
      finding({
        checkId: "C-06",
        method: "llm",
        severity: "high",
        kind: "unsupported_claim",
        fieldType: "specimen_claim",
        subjectKey: specimen,
        title: `The IFU claims ${SPECIMEN_LABEL(specimen)}s without supporting evidence`,
        message: `${docLabel(ifu)} lists ${SPECIMEN_LABEL(specimen)} as a specimen type, but ${gaps.join("; ")}. A specimen claim needs analytical and clinical performance data for that specimen (Annex II 6.1, Annex XIII).`,
        referenceValue: null,
        // Only verbatim passages are cited; the absence of data is stated in the message,
        // and the evidence documents' own specimen sections are shown for context.
        citations: [
          deviation,
          ...notValidated.map((s) => cite(s, "reference")).filter((c): c is Citation => Boolean(c)),
          ...specimenSections(ctx, [...analyticalSlots, ...clinicalSlots]),
        ],
        catalogueRefs: ["T-1.1(c)(vi)", "T-6.1.1"],
      })
    );
  }

  // 2. Specimen storage claimed in the IFU needs a stability study for that specimen.
  for (const claim of statements.filter((s) => s.role === "storage_claim" && s.doc.versionId === ifu.versionId)) {
    const evidence = ofRole("stability_evidence", claim.specimen, analyticalSlots);
    if (evidence.length > 0) continue;
    const deviation = cite(claim, "deviation");
    if (!deviation) continue;
    const covered = [...new Set(statements.filter((s) => s.role === "stability_evidence").map((s) => SPECIMEN_LABEL(s.specimen)))];
    const apr = docsInSlots(ctx, analyticalSlots)[0];
    findings.push(
      finding({
        checkId: "C-06",
        method: "llm",
        severity: "medium",
        kind: "unsupported_claim",
        fieldType: "specimen_stability",
        subjectKey: claim.specimen,
        title: `The IFU claims ${SPECIMEN_LABEL(claim.specimen)} storage (${claim.detail ?? "a storage condition"}) with no stability data`,
        message: `${docLabel(ifu)} allows ${SPECIMEN_LABEL(claim.specimen)} storage of ${claim.detail ?? "the stated condition"} before testing. The specimen stability data${apr ? ` in ${docLabel(apr)}` : ""} cover ${covered.length ? covered.join(" and ") : "no specimen"} only.`,
        referenceValue: null,
        citations: [
          deviation,
          ...statements
            .filter((s) => s.role === "stability_evidence")
            .map((s) => cite(s, "reference"))
            .filter((c): c is Citation => Boolean(c)),
        ],
        catalogueRefs: ["T-6.1.1", "G-20.4.1(q)"],
      })
    );
  }

  // 3. Collection method (clinician vs self) must agree across documents.
  for (const specimen of [...new Set(statements.filter((s) => s.role === "claimed_use").map((s) => s.specimen))]) {
    const withMethod = statements.filter((s) => s.role === "claimed_use" && s.specimen === specimen && s.collection !== "unspecified");
    const perDoc = [...new Map(withMethod.map((s) => [s.doc.versionId, s])).values()];
    if (perDoc.length < 2) continue;
    const reference = majority(perDoc, (s) => s.collection);
    if (!reference) continue;
    for (const s of perDoc.filter((p) => p.collection !== reference.collection)) {
      const deviation = cite(s, "deviation");
      if (!deviation) continue;
      const agreeing = perDoc.filter((p) => p.collection === reference.collection);
      findings.push(
        finding({
          checkId: "C-06",
          method: "llm",
          severity: "high",
          kind: "inconsistent",
          fieldType: "specimen_collection",
          subjectKey: `${specimen}:${name(s.doc)}`,
          title: `${name(s.doc)} says ${s.collection}-collected ${SPECIMEN_LABEL(specimen)}s; ${agreeing.map((p) => name(p.doc)).join(", ")} say ${reference.collection}-collected`,
          message: `${docLabel(s.doc)} describes the ${SPECIMEN_LABEL(specimen)} as ${s.collection}-collected ("${deviation.quote}"). ${agreeing.map((p) => name(p.doc)).join(", ")} describe it as ${reference.collection}-collected. Self-collection is a different specimen claim that needs its own evidence.`,
          referenceValue: `${reference.collection}-collected ${SPECIMEN_LABEL(specimen)}`,
          citations: [deviation, ...agreeing.slice(0, 2).map((p) => cite(p, "reference")).filter((c): c is Citation => Boolean(c))],
          catalogueRefs: ["T-1.1(c)(vi)"],
        })
      );
    }
  }
  return { checkId: "C-06", findings, skipped: null };
}

/** Heading of each evidence document's specimen section ("3 Specimen types and stability"), verbatim. */
function specimenSections(ctx: CheckContext, slots: string[]): Citation[] {
  return uniqueDocs(docsInSlots(ctx, slots)).flatMap((doc) => {
    const view = documentLines(doc);
    const section = view.sections.find((s) => /specimen|sample|clinical performance/i.test(s.title));
    return section ? [citeLine(doc, section.start, "context")] : [];
  });
}

// ── C-11: analytical performance claims match reports ──────────────────

type Claim = PerformanceExtract["claims"][number] & { doc: CheckDocument };

const targetKey = (target: string | null) => (target ? (/[A-Za-z]{2,}/.exec(target)?.[0] ?? target).toUpperCase() : "ALL");
const isThreeTimesLod = (level: string | null) => Boolean(level && /3\s*[×x]/i.test(level));

function percentValue(claim: Claim): number | null {
  if (claim.unit && /%/.test(claim.unit) && claim.value) return parseNumber(claim.value);
  if (claim.value && claim.numerator == null && parseNumber(claim.value) != null && Number(parseNumber(claim.value)) <= 100) return parseNumber(claim.value);
  return null;
}

function showClaim(claim: Claim): string {
  if (claim.characteristic === "limit_of_detection") return `${claim.value ?? "?"} ${claim.unit ?? ""}`.trim();
  if (claim.characteristic === "cross_reactivity") return `${claim.count ?? claim.value} organisms`;
  const pct = percentValue(claim);
  const fraction = claim.numerator != null && claim.denominator != null ? `${formatNumber(claim.numerator)}/${formatNumber(claim.denominator)}` : null;
  if (pct != null && fraction) return `${claim.value}% (${fraction})`;
  if (fraction) return fraction;
  return pct != null ? `${claim.value}%` : (claim.value ?? "?");
}

/** null = agree / cannot compare; otherwise a short reason. */
function compareClaims(claim: Claim, reference: Claim): string | null {
  switch (claim.characteristic) {
    case "limit_of_detection": {
      const a = claim.value ? parseNumber(claim.value) : null;
      const b = reference.value ? parseNumber(reference.value) : null;
      if (a == null || b == null) return null;
      const unitA = claim.unit ? canonicalUnit(claim.unit) : null;
      const unitB = reference.unit ? canonicalUnit(reference.unit) : null;
      if (unitA && unitB && unitA !== unitB) return `unit ${unitA} instead of ${unitB}`;
      return a === b ? null : `${formatNumber(a)} instead of ${formatNumber(b)}`;
    }
    case "cross_reactivity": {
      const a = claim.count ?? (claim.value ? parseNumber(claim.value) : null);
      const b = reference.count ?? (reference.value ? parseNumber(reference.value) : null);
      if (a == null || b == null || a === b) return null;
      return `${a} organisms instead of ${b}`;
    }
    case "precision": {
      if (claim.numerator != null && claim.denominator != null && reference.numerator != null && reference.denominator != null) {
        if (claim.numerator === reference.numerator && claim.denominator === reference.denominator) return null;
        return `${claim.numerator}/${claim.denominator} instead of ${reference.numerator}/${reference.denominator}`;
      }
      const pct = percentValue(claim);
      if (pct == null || reference.numerator == null || reference.denominator == null) return null;
      const expected = percentOf(reference.numerator, reference.denominator, decimalsOf(claim.value ?? ""));
      return expected === pct ? null : `${pct}% instead of ${expected}%`;
    }
    default:
      return null;
  }
}

const CHARACTERISTIC_LABEL: Record<string, string> = {
  limit_of_detection: "limit of detection",
  precision: "precision at 3× LoD",
  cross_reactivity: "cross-reactivity panel",
};

export async function checkAnalyticalClaims(ctx: CheckContext): Promise<CheckRunResult> {
  if (!ctx.llm) return { checkId: "C-11", findings: [], skipped: NO_LLM };
  const apr = docBySlot(ctx, "analytical_performance");
  if (!apr) return { checkId: "C-11", findings: [], skipped: "No analytical performance report to compare with." };
  const others = uniqueDocs(docsInSlots(ctx, ["ifu", "per", "ssp"])).filter((d) => d.versionId !== apr.versionId);
  const all = await Promise.all([apr, ...others].map(async (doc) => ({ doc, perf: await extractFamily(ctx, "performance", doc) })));
  const claims: Claim[] = all.flatMap(({ doc, perf }) => (perf?.claims ?? []).map((c) => ({ ...c, doc })));
  const relevant = (c: Claim) =>
    c.characteristic === "limit_of_detection" ||
    c.characteristic === "cross_reactivity" ||
    (c.characteristic === "precision" && isThreeTimesLod(c.level));
  const referenceClaims = claims.filter((c) => c.doc.versionId === apr.versionId && relevant(c));
  const findings: FindingDraft[] = [];
  for (const claim of claims.filter((c) => c.doc.versionId !== apr.versionId && relevant(c))) {
    const reference = referenceClaims.find(
      (r) => r.characteristic === claim.characteristic && (claim.characteristic === "cross_reactivity" || targetKey(r.target) === targetKey(claim.target))
    );
    if (!reference) continue;
    const difference = compareClaims(claim, reference);
    if (!difference) continue;
    const deviation = guardQuote(claim.doc, claim.quote, "deviation", showClaim(claim));
    const ref = guardQuote(apr, reference.quote, "reference", showClaim(reference));
    if (!deviation || !ref) continue;
    const label = CHARACTERISTIC_LABEL[claim.characteristic] ?? claim.characteristic;
    const target = claim.characteristic === "cross_reactivity" ? "" : `${targetKey(claim.target)} `;
    const agreeing = claims.filter(
      (c) => c !== claim && c.doc.versionId !== apr.versionId && c.characteristic === claim.characteristic && targetKey(c.target) === targetKey(claim.target) && !compareClaims(c, reference)
    );
    findings.push(
      finding({
        checkId: "C-11",
        method: "llm",
        severity: claim.characteristic === "limit_of_detection" ? "high" : "medium",
        kind: "inconsistent",
        fieldType: claim.characteristic,
        subjectKey: `${targetKey(claim.target)}:${name(claim.doc)}`,
        title: `${name(claim.doc)} states ${target}${label} ${showClaim(claim)}; ${name(apr)} reports ${showClaim(reference)}`,
        message: `${docLabel(claim.doc)} gives the ${target}${label} as ${showClaim(claim)} (${difference}). The analytical performance report ${docLabel(apr)} reports ${showClaim(reference)}${agreeing.length ? `, as do ${[...new Set(agreeing.map((c) => name(c.doc)))].join(", ")}` : ""}. Performance claims must match the study that supports them.`,
        referenceValue: showClaim(reference),
        citations: [deviation, ref, ...agreeing.slice(0, 2).map((c) => guardQuote(c.doc, c.quote, "context", showClaim(c))).filter((c): c is Citation => Boolean(c))],
        catalogueRefs: ["G-9.1(a)", "G-20.4.1(w)", "T-6.1.3"],
      })
    );
  }
  return { checkId: "C-11", findings, skipped: null };
}
