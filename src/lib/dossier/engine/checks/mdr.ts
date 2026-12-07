import { docBySlot, docsInSlots, finding, quoteList } from "@/lib/dossier/engine/checks/helpers";
import { parseNumber } from "@/lib/dossier/engine/normalize";
import { citeLine, docLabel, documentLines, normalizeSpace } from "@/lib/dossier/engine/text";
import type { CheckContext, CheckDocument, CheckRunResult, FindingDraft } from "@/lib/dossier/engine/types";

/**
 * MDR checks M-01 … M-10 (plan 2, P20–P21). Like the US checks, all are
 * extract-then-rule: values are read from headed lists, labelled cells and
 * a fixed vocabulary (materials, sterilisation methods, outcome measures),
 * then compared across documents. Known limit: paraphrases (an indication
 * reworded in the CER, a material by trade name) read as different, and
 * claims outside the vocabulary are not read; an LLM pass would close that.
 */

type Hit = { doc: CheckDocument; line: number; value: string };
const name = (doc: CheckDocument) => doc.docNumber ?? doc.filename;
const implantOrIII = (ctx: CheckContext) => ctx.scope.deviceClass === "III" || ctx.scope.flags.includes("implantable");

/** Lines of the sections whose title matches (headings excluded). */
function sectionLines(doc: CheckDocument, title: RegExp): { text: string; line: number }[] {
  const view = documentLines(doc);
  return view.sections
    .filter((s) => title.test(s.title))
    .flatMap((s) => view.lines.slice(s.start + 1, s.end).map((text, i) => ({ text, line: s.start + 1 + i })))
    .filter((l) => l.text.length > 0);
}

/** A list marker: typed "- " / "• ", or a Word bullet or number written in by docx-numbering ("1.", "a)", "ii."). */
const LIST_MARKER = /^(?:[-•–▪◦·]|\(?(?:\d{1,2}|[a-z]|[ivx]{1,4})[.)])\s+/i;

/** List items of the sections whose title matches. */
function listItems(doc: CheckDocument, title: RegExp): { text: string; line: number }[] {
  return sectionLines(doc, title)
    .filter((l) => LIST_MARKER.test(l.text))
    .map((l) => ({ text: l.text.replace(LIST_MARKER, "").replace(/[.;]$/, ""), line: l.line }));
}

const STOP = new Set(["the", "a", "an", "of", "to", "at", "in", "on", "or", "and", "with", "for", "from", "up", "by"]);
const contentWords = (text: string) => normalizeSpace(text).toLowerCase().replace(/[^\p{L}\p{N}\s-]/gu, " ").split(/\s+/).filter((w) => w && !STOP.has(w));

/** An item is covered when the text holds at least 80 % of its content words (order and wording around them may differ). */
function covers(text: string, item: string): boolean {
  const have = new Set(contentWords(text));
  const want = contentWords(item);
  return want.length > 0 && want.filter((w) => have.has(w)).length / want.length >= 0.8;
}

const fullText = (doc: CheckDocument) => documentLines(doc).lines.join("\n");

// ── Outcome claims (M-01, M-04) ─────────────────────────────────────────

// Outcome words across device families: orthopaedic / spine, surgical
// energy (haemostasis, thermal injury), cardiovascular (patency, restenosis),
// wound and general surgery.
const OUTCOME_WORDS =
  "fusion|revision|reoperation|re-?intervention|success|survival|complication|infection|subsidence|migration|adverse event|serious adverse event|" +
  "ha?emostasis|thermal (?:injury|injuries|spread|damage)|burn|bleeding|re-?bleeding|bleed|perforation|mortality|death|seroma|haematoma|hematoma|" +
  "restenosis|patency|occlusion|thrombosis|stenosis|explant|malfunction|device failure|conversion|leak|dehiscence|recurrence|healing|wound healing|pain relief";
const OUTCOME = new RegExp(`\\b(${OUTCOME_WORDS})s?\\b[^%\\n]{0,40}\\brates?\\b|\\brates? of (${OUTCOME_WORDS})\\b|\\b(survivorship|success rate)\\b`, "i");

/** One key per outcome whatever the spelling: "hemostasis" = "haemostasis", "re-intervention" = "reintervention". */
const outcomeKey = (word: string) =>
  word
    .toLowerCase()
    .replace(/^hemo/, "haemo")
    .replace(/^hematoma/, "haematoma")
    .replace(/-/g, "")
    .replace(/thermal (injury|injuries|spread|damage)/, "thermal injury")
    .replace(/(?<!si)s$/, ""); // "complications" → "complication", "haemostasis" stays
const PERCENT = /(\d+(?:[.,]\d+)?)\s?%/;

export type OutcomeClaim = Hit & { outcome: string; percent: number };

/** "Fusion rate at 24 months: 94.2 %", or a table row "Fusion rate" | "94.2 %". */
export function outcomeClaims(doc: CheckDocument): OutcomeClaim[] {
  const { lines } = documentLines(doc);
  const out: OutcomeClaim[] = [];
  lines.forEach((line, index) => {
    const outcome = OUTCOME.exec(line);
    if (!outcome) return;
    const key = outcomeKey(outcome[1] ?? outcome[2] ?? outcome[3] ?? "");
    const inline = PERCENT.exec(line.slice(outcome.index));
    const next = !inline && PERCENT.exec(lines[index + 1] ?? "");
    const match = inline || next;
    if (!match) return;
    const percent = parseNumber(match[1]!.replace(",", "."));
    if (percent == null) return;
    out.push({ doc, line: inline ? index : index + 1, value: `${match[1]} %`, outcome: key, percent });
  });
  return out;
}

function claimMismatches(ctx: CheckContext, checkId: "M-01" | "M-04", claimants: CheckDocument[], refs: string[], what: string): FindingDraft[] {
  const cer = docBySlot(ctx, "cer");
  if (!cer) return [];
  const reported = outcomeClaims(cer);
  const findings: FindingDraft[] = [];
  for (const doc of claimants) {
    if (doc.versionId === cer.versionId) continue;
    for (const claim of outcomeClaims(doc)) {
      const source = reported.filter((r) => r.outcome === claim.outcome);
      if (source.length === 0 || source.some((r) => Math.abs(r.percent - claim.percent) < 0.05)) continue;
      findings.push(
        finding({
          checkId,
          severity: "high",
          kind: "unsupported_claim",
          fieldType: "clinical_outcome",
          subjectKey: `${name(doc)}:${claim.outcome}`,
          title: `${name(doc)} gives a ${claim.outcome} rate of ${claim.value}; the CER reports ${source[0]!.value}`,
          message: `${docLabel(doc)} states a ${claim.outcome} rate of ${claim.value}. ${docLabel(cer)} reports ${source.map((s) => s.value).join(", ")}. ${what}`,
          referenceValue: source[0]!.value,
          citations: [citeLine(doc, claim.line, "deviation", { value: claim.value }), citeLine(cer, source[0]!.line, "reference", { value: source[0]!.value })],
          catalogueRefs: refs,
        })
      );
    }
  }
  return findings;
}

// ── M-01: clinical claims in the IFU and labelling are in the CER ──────

export function checkClaimsInCer(ctx: CheckContext): CheckRunResult {
  if (!docBySlot(ctx, "cer")) return { checkId: "M-01", findings: [], skipped: "No clinical evaluation report." };
  const claimants = docsInSlots(ctx, ["ifu", "labels"]);
  return {
    checkId: "M-01",
    findings: claimMismatches(ctx, "M-01", claimants, ["mdr:Art.61(1)", "mdr:I-23.4(e)"], "Clinical claims in the information supplied must be supported by the clinical evaluation (Art. 61(1), Annex I 23.4(e))."),
    skipped: null,
  };
}

// ── M-02: the CER covers every indication and variant; equivalence ─────

const INDICATIONS = /^indications?( for use)?$/i;

export function checkCerCoverage(ctx: CheckContext): CheckRunResult {
  const cer = docBySlot(ctx, "cer");
  if (!cer) return { checkId: "M-02", findings: [], skipped: "No clinical evaluation report." };
  const text = fullText(cer);
  const findings: FindingDraft[] = [];

  // Indications of the IFU the CER does not evaluate.
  const ifu = docBySlot(ctx, "ifu");
  for (const item of ifu ? listItems(ifu, INDICATIONS) : []) {
    if (covers(text, item.text)) continue;
    findings.push(
      finding({
        checkId: "M-02",
        severity: "high",
        kind: "unsupported_claim",
        fieldType: "cer_indication",
        subjectKey: `indication:${contentWords(item.text).slice(0, 6).join(" ")}`,
        title: `The CER does not evaluate the IFU indication "${item.text}"`,
        message: `${docLabel(ifu!)} lists the indication "${item.text}". ${docLabel(cer)} does not evaluate it. The clinical evaluation must cover every indication claimed (Annex XIV Part A 4, Annex I 23.4(b)).`,
        referenceValue: null,
        citations: [citeLine(ifu!, item.line, "deviation"), citeLine(cer, 0, "reference")],
        catalogueRefs: ["mdr:XIV-A.4", "mdr:I-23.4(b)"],
      })
    );
  }

  // Variants on the market the CER leaves out, when it lists variants at all.
  const variants = ctx.scope.variants.filter((v) => v.catalogueNumber);
  const named = variants.filter((v) => text.includes(v.catalogueNumber));
  const allVariants = /\ball (variants|sizes|configurations|models)\b/i.test(text);
  if (named.length > 0 && !allVariants) {
    const missing = variants.filter((v) => !text.includes(v.catalogueNumber));
    if (missing.length > 0) {
      const line = documentLines(cer).lines.findIndex((l) => named.some((v) => l.includes(v.catalogueNumber)));
      findings.push(
        finding({
          checkId: "M-02",
          severity: "high",
          kind: "unsupported_claim",
          fieldType: "cer_variant",
          subjectKey: `variants:${missing.map((v) => v.catalogueNumber).join(",")}`,
          title: `The CER does not cover ${missing.map((v) => v.catalogueNumber).join(", ")}`,
          message: `${docLabel(cer)} names ${quoteList(named.map((v) => v.catalogueNumber))} but not ${quoteList(missing.map((v) => v.catalogueNumber))}, which the scope lists as placed on the market. The clinical evaluation must cover every variant (Annex XIV Part A 4).`,
          referenceValue: variants.map((v) => v.catalogueNumber).join(", "),
          citations: [citeLine(cer, Math.max(0, line), "deviation")],
          catalogueRefs: ["mdr:XIV-A.4", "mdr:II-1.1(i)"],
        })
      );
    }
  }

  // Equivalence for an implantable or class III device needs a contract for full access (Art. 61(5)).
  const lines = documentLines(cer).lines;
  const claim = lines.findIndex((l) => /\b(is|are|was|considered|claimed|demonstrated)\s+(to be\s+)?equivalent\b|\bequivalence (to|with)\b|\bequivalent device\b/i.test(l) && !/\bno equivalen|\bnot (claimed|used)\b/i.test(l));
  if (claim >= 0 && implantOrIII(ctx) && !/\bcontract\b|\bfull (and )?(ongoing )?access\b/i.test(text)) {
    findings.push(
      finding({
        checkId: "M-02",
        severity: "high",
        kind: "unsupported_claim",
        fieldType: "cer_equivalence",
        subjectKey: "equivalence",
        title: "The CER claims equivalence without a contract for access to the equivalent device's technical documentation",
        message: `${docLabel(cer)} relies on equivalence: "${lines[claim]}". For an implantable or class III device, equivalence may be claimed only when a contract with the other manufacturer gives full ongoing access to its technical documentation (Art. 61(5)). The CER mentions no such contract.`,
        referenceValue: null,
        citations: [citeLine(cer, claim, "deviation")],
        catalogueRefs: ["mdr:Art.61(5)", "mdr:XIV-A.3"],
      })
    );
  }
  return { checkId: "M-02", findings, skipped: null };
}

// ── M-03: PMCF present or justified ─────────────────────────────────────

export function checkPmcf(ctx: CheckContext): CheckRunResult {
  if (docBySlot(ctx, "pmcf")) return { checkId: "M-03", findings: [], skipped: null };
  const findings: FindingDraft[] = [];
  for (const doc of docsInSlots(ctx, ["cer", "pms_plan"])) {
    const lines = documentLines(doc).lines;
    const index = lines.findIndex((l) => /\b(PMCF|post-market clinical follow-up)\b/i.test(l) && /\bnot (applicable|required|needed|planned)\b|\bn\/a\b/i.test(l));
    if (index < 0) continue;
    const window = lines.slice(index, index + 3).join(" ");
    if (/\b(because|since|as|justif\w*|rationale|sufficient|well-established)\b/i.test(window)) continue;
    findings.push(
      finding({
        checkId: "M-03",
        severity: "high",
        kind: "na_without_reason",
        fieldType: "pmcf_justification",
        subjectKey: name(doc),
        title: `${name(doc)} says PMCF is not needed, with no justification and no PMCF plan`,
        message: `${docLabel(doc)} states "${lines[index]}". There is no PMCF plan and no justification. Annex II 6.1(d) and Annex III 1.1(b) require the PMCF plan and evaluation report, or a justification why PMCF does not apply.`,
        referenceValue: null,
        citations: [citeLine(doc, index, "deviation")],
        catalogueRefs: ["mdr:II-6.1(d)", "mdr:III-1.1(b)"],
      })
    );
  }
  return { checkId: "M-03", findings, skipped: null };
}

// ── M-04: SSCP consistent with the CER and the IFU ─────────────────────

const CONTRAINDICATIONS = /^contra-?indications?$/i;

export function checkSscp(ctx: CheckContext): CheckRunResult {
  const sscp = docBySlot(ctx, "sscp");
  if (!sscp) return { checkId: "M-04", findings: [], skipped: "No SSCP." };
  const findings = claimMismatches(ctx, "M-04", [sscp], ["mdr:Art.32(2)", "mdr:XIV-A.4"], "The SSCP summarises the clinical evaluation and must give its results (Art. 32(2)(f)).");
  const ifu = docBySlot(ctx, "ifu");
  if (ifu) {
    const sscpText = fullText(sscp);
    for (const [title, label, ref] of [
      [INDICATIONS, "indication", "mdr:I-23.4(b)"],
      [CONTRAINDICATIONS, "contraindication", "mdr:I-23.4(g)"],
    ] as const) {
      // Compare only when the SSCP has the section at all (a missing section is a completeness question).
      if (!documentLines(sscp).sections.some((s) => new RegExp(label.slice(0, 8), "i").test(s.title))) continue;
      for (const item of listItems(ifu, title)) {
        if (covers(sscpText, item.text)) continue;
        findings.push(
          finding({
            checkId: "M-04",
            severity: "medium",
            kind: "inconsistent",
            fieldType: `sscp_${label}`,
            subjectKey: `${label}:${contentWords(item.text).slice(0, 6).join(" ")}`,
            title: `The SSCP leaves out the IFU ${label} "${item.text}"`,
            message: `${docLabel(ifu)} lists the ${label} "${item.text}". ${docLabel(sscp)} does not. The SSCP must give the intended purpose, indications, contraindications and target populations as in the IFU (Art. 32(2)(b)).`,
            referenceValue: item.text,
            citations: [citeLine(sscp, 0, "deviation"), citeLine(ifu, item.line, "reference")],
            catalogueRefs: ["mdr:Art.32(2)", ref],
          })
        );
      }
    }
  }
  return { checkId: "M-04", findings, skipped: null };
}

// ── M-05: materials = biological evaluation; CMR / ED ──────────────────

const MATERIALS: { key: string; pattern: RegExp }[] = [
  { key: "PEEK", pattern: /\bPEEK\b|polyether ?ether ?ketone/i },
  { key: "titanium", pattern: /\btitanium\b|\bTi-?6Al-?4V\b/i },
  { key: "tantalum", pattern: /\btantalum\b/i },
  { key: "cobalt-chromium", pattern: /\bcobalt[- ]chrom(e|ium)\b|\bCoCr(Mo)?\b/i },
  { key: "stainless steel", pattern: /\bstainless steel\b/i },
  { key: "nitinol", pattern: /\bnitinol\b|\bnickel[- ]titanium\b/i },
  { key: "UHMWPE", pattern: /\bUHMWPE\b|ultra-high molecular weight polyethylene/i },
  { key: "silicone", pattern: /\bsilicone\b/i },
  { key: "PVC", pattern: /\bPVC\b|polyvinyl chloride/i },
  { key: "polyurethane", pattern: /\bpolyurethane\b/i },
  { key: "PTFE", pattern: /\bPTFE\b|polytetrafluoroethylene/i },
  { key: "polypropylene", pattern: /\bpolypropylene\b/i },
  { key: "hydroxyapatite", pattern: /\bhydroxyapatite\b/i },
  { key: "PMMA", pattern: /\bPMMA\b|polymethyl methacrylate|bone cement/i },
];

function materialsIn(lines: { text: string; line: number }[]): Map<string, number> {
  const found = new Map<string, number>();
  for (const { text, line } of lines) for (const m of MATERIALS) if (m.pattern.test(text) && !found.has(m.key)) found.set(m.key, line);
  return found;
}

export function checkMaterials(ctx: CheckContext): CheckRunResult {
  const description = docBySlot(ctx, "device_description");
  const bio = docBySlot(ctx, "biological_evaluation");
  if (!description || !bio) return { checkId: "M-05", findings: [], skipped: "Needs a device description and a biological evaluation." };
  const findings: FindingDraft[] = [];
  const described = materialsIn(sectionLines(description, /material|composition/i));
  const evaluated = materialsIn(documentLines(bio).lines.map((text, line) => ({ text, line })));
  for (const [material, line] of described) {
    if (evaluated.has(material)) continue;
    findings.push(
      finding({
        checkId: "M-05",
        severity: "high",
        kind: "missing",
        fieldType: "biological_evaluation_material",
        subjectKey: `material:${material}`,
        title: `${material} is a body-contacting material in ${name(description)} but not in the biological evaluation`,
        message: `${docLabel(description)} lists ${material} among the materials in contact with the body. ${docLabel(bio)} does not evaluate it. Every material in direct or indirect contact must be identified and evaluated (Annex II 1.1(k), 6.1(b); Annex I 10.1).`,
        referenceValue: null,
        citations: [citeLine(description, line, "deviation", { value: material }), citeLine(bio, 0, "reference")],
        catalogueRefs: ["mdr:II-1.1(k)", "mdr:I-10.1", "mdr:II-6.1(b)-bio"],
      })
    );
  }
  // CMR / endocrine disruptors above 0.1 % w/w: justified and labelled (Annex I 10.4.2, 10.4.5).
  const bioLines = documentLines(bio).lines;
  const above = bioLines.findIndex((l) => /\b(CMR|endocrine)/i.test(l) && /0[.,]1\s?%/.test(l) && !/\bno\b|\bnot\b|\bnone\b|\bbelow\b/i.test(l));
  if (ctx.scope.flags.includes("cmr_ed") || above >= 0) {
    const justified = bioLines.some((l) => /justif/i.test(l) && /\b(CMR|endocrine|substance)/i.test(l));
    const labelled = docsInSlots(ctx, ["labels"]).some((doc) => /\bCMR\b|endocrine|phthalate|DEHP|cobalt/i.test(fullText(doc)));
    for (const [ok, what, ref] of [
      [justified, "a justification in the biological evaluation (Annex I 10.4.2)", "mdr:I-10.4.2"],
      [labelled, "a statement on the label (Annex I 10.4.5)", "mdr:I-10.4.5"],
    ] as const) {
      if (ok) continue;
      findings.push(
        finding({
          checkId: "M-05",
          severity: "high",
          kind: "missing",
          fieldType: ref === "mdr:I-10.4.2" ? "cmr_justification" : "cmr_label",
          subjectKey: ref,
          title: `CMR / endocrine-disrupting substances above 0.1 % w/w without ${what.split(" (")[0]}`,
          message: `${above >= 0 ? `${docLabel(bio)} reports "${bioLines[above]}"` : "The scope says the device contains CMR or endocrine-disrupting substances above 0.1 % w/w"}. The dossier has no ${what}.`,
          referenceValue: null,
          citations: above >= 0 ? [citeLine(bio, above, "deviation")] : [citeLine(bio, 0, "context")],
          catalogueRefs: [ref, "mdr:II-6.2(d)"],
        })
      );
    }
  }
  return { checkId: "M-05", findings, skipped: null };
}

// ── M-06: sterile claim and method = sterilisation validation ──────────

type Method = "ethylene oxide" | "irradiation" | "steam" | "aseptic processing" | "hydrogen peroxide";
const METHODS: { method: Method; pattern: RegExp }[] = [
  { method: "ethylene oxide", pattern: /\bSTERILE\s+EO\b|\bethylene oxide\b|\bEtO\b/i },
  { method: "irradiation", pattern: /\bSTERILE\s+R\b|\bgamma\b|\birradiat\w*|\belectron beam\b|\be-beam\b/i },
  { method: "steam", pattern: /\bsteam\b|\bmoist heat\b/i },
  { method: "aseptic processing", pattern: /\bSTERILE\s+A\b|\baseptic(ally)? process/i },
  { method: "hydrogen peroxide", pattern: /\bvaporized hydrogen peroxide\b|\bVHP\b/i },
];
const methodsIn = (line: string) => METHODS.filter((m) => m.pattern.test(line)).map((m) => m.method);

export function checkSterilisation(ctx: CheckContext): CheckRunResult {
  if (!ctx.scope.flags.includes("sterile")) return { checkId: "M-06", findings: [], skipped: "The scope does not claim a sterile device." };
  // A system can hold parts sterilised differently (steam-sterilised reusable
  // forceps, an EO-sterilised single-use pencil): every method a validation
  // report validates counts, across all of them. Negated mentions ("EO was
  // not used") do not.
  const validations = docsInSlots(ctx, ["sterilisation_validation"]);
  const validation = validations[0] ?? docBySlot(ctx, "sterilisation_validation");
  const findings: FindingDraft[] = [];
  const validatedMethods = new Map<Method, { doc: CheckDocument; line: number }>();
  for (const doc of validations.length ? validations : validation ? [validation] : []) {
    documentLines(doc).lines.forEach((line, i) => {
      if (/(not|no|never|instead of|rather than|unlike|excluded)/i.test(line)) return;
      for (const method of methodsIn(line)) if (!validatedMethods.has(method)) validatedMethods.set(method, { doc, line: i });
    });
  }
  const first = [...validatedMethods.entries()][0];
  const validated: { method: Method; line: number; doc: CheckDocument } | null = first ? { method: first[0], ...first[1] } : null;
  const validatedList = [...validatedMethods.keys()].join(" and ");
  const labels = docsInSlots(ctx, ["labels"]);
  for (const doc of uniqueByVersion([...labels, ...docsInSlots(ctx, ["ifu", "device_description"])])) {
    const lines = documentLines(doc).lines;
    const wrong = validated
      ? lines.flatMap((l, i) => (/steril/i.test(l) || /^STERILE\b/.test(l) || METHODS.some((m) => m.pattern.test(l)) ? methodsIn(l).filter((m) => !validatedMethods.has(m)).map((m) => ({ i, m })) : []))
      : [];
    if (wrong.length > 0) {
      findings.push(
        finding({
          checkId: "M-06",
          severity: "high",
          kind: "inconsistent",
          fieldType: "sterilisation_method",
          subjectKey: name(doc),
          title: `${name(doc)} gives the sterilisation method as ${wrong[0]!.m}; the validation is ${validatedList}`,
          message: `${docLabel(doc)} states "${lines[wrong[0]!.i]}". ${docLabel(validated!.doc)} validates ${validatedList}. The label must show the sterilisation method actually used (Annex I 23.2(l)), and it must be the validated one (Annex II 6.2(e)).`,
          referenceValue: validatedList,
          citations: [...wrong.map((w) => citeLine(doc, w.i, "deviation", { value: w.m })), citeLine(validated!.doc, validated!.line, "reference", { value: validated!.method })],
          catalogueRefs: ["mdr:I-23.2(l)", "mdr:II-6.2(e)"],
        })
      );
    }
  }
  for (const label of labels) {
    if (/\bsterile\b/i.test(fullText(label))) continue;
    findings.push(
      finding({
        checkId: "M-06",
        severity: "high",
        kind: "missing",
        fieldType: "sterile_indication",
        subjectKey: `${name(label)}:sterile`,
        title: `${name(label)} does not show that the device is sterile`,
        message: `The scope says the device is supplied sterile. ${docLabel(label)} has no sterile indication or method (Annex I 23.2(l)).`,
        referenceValue: null,
        citations: [citeLine(label, 0, "deviation")],
        catalogueRefs: ["mdr:I-23.2(l)"],
      })
    );
  }
  return { checkId: "M-06", findings, skipped: validation ? null : "No sterilisation validation to compare with." };
}

function uniqueByVersion(docs: CheckDocument[]): CheckDocument[] {
  const seen = new Set<string>();
  return docs.filter((d) => (seen.has(d.versionId) ? false : (seen.add(d.versionId), true)));
}

// ── M-07: shelf life = ageing data; lifetime consistent ────────────────

const DURATION = /(\d+(?:[.,]\d+)?)[\s-]*(years?|months?)\b/i;
const months = (m: RegExpExecArray) => (parseNumber(m[1]!.replace(",", ".")) ?? 0) * (/^year/i.test(m[2]!) ? 12 : 1);
const durationLabel = (n: number) => (n % 12 === 0 ? `${n / 12} year${n === 12 ? "" : "s"}` : `${n} months`);

export function checkShelfLife(ctx: CheckContext): CheckRunResult {
  const study = docBySlot(ctx, "shelf_life");
  const findings: FindingDraft[] = [];
  if (study) {
    const lines = documentLines(study).lines;
    const supportLine = lines.findIndex((l) => /\bsupport/i.test(l) && /shelf[- ]life/i.test(l) && DURATION.test(l));
    if (supportLine >= 0) {
      // Quote the supporting sentence only: the same line may announce a longer claim to come.
      const sentence = lines[supportLine]!.split(/(?<=[.;])\s+/).find((part) => /\bsupport/i.test(part) && DURATION.test(part)) ?? lines[supportLine]!;
      const supported = months(DURATION.exec(sentence)!);
      for (const doc of uniqueByVersion(docsInSlots(ctx, ["ifu", "labels", "device_description"]))) {
        const docLines = documentLines(doc).lines;
        const claims: { i: number; n: number }[] = [];
        docLines.forEach((l, i) => {
          const sameLine = /shelf[- ]life/i.test(l) ? DURATION.exec(l) : null;
          const next = !sameLine && /^shelf[- ]life$/i.test(l) ? DURATION.exec(docLines[i + 1] ?? "") : null;
          const m = sameLine ?? next;
          if (m) claims.push({ i: sameLine ? i : i + 1, n: months(m) });
        });
        const over = claims.filter((c) => c.n > supported);
        if (over.length === 0) continue;
        findings.push(
          finding({
            checkId: "M-07",
            severity: "high",
            kind: "unsupported_claim",
            fieldType: "shelf_life",
            subjectKey: name(doc),
            title: `${name(doc)} claims a shelf life of ${durationLabel(over[0]!.n)}; the ageing study supports ${durationLabel(supported)}`,
            message: `${docLabel(doc)} states "${docLines[over[0]!.i]}". ${docLabel(study)} concludes: "${sentence}". A shelf life must be supported by stability data (Annex II 6.1(b)) and the use-by date on the label follows from it (Annex I 23.2(i)).`,
            referenceValue: durationLabel(supported),
            citations: [...over.map((c) => citeLine(doc, c.i, "deviation", { value: durationLabel(c.n) })), citeLine(study, supportLine, "reference", { value: durationLabel(supported), quote: sentence })],
            catalogueRefs: ["mdr:II-6.1(b)-stab", "mdr:I-23.2(i)", "mdr:I-6"],
          })
        );
      }
    }
  }
  // Expected lifetime: the same everywhere it is stated.
  const lifetimes: (Hit & { months: number | "patient" })[] = [];
  for (const doc of uniqueByVersion(docsInSlots(ctx, ["ifu", "implant_card", "risk_management", "cer", "sscp", "device_description"]))) {
    documentLines(doc).lines.forEach((l, i) => {
      if (!/\b(lifetime|service life)\b/i.test(l)) return;
      if (/\b(of|for) the patient\b|\bpermanent\b|\brest of (your|the patient's) life\b/i.test(l)) lifetimes.push({ doc, line: i, value: "lifetime of the patient", months: "patient" });
      else {
        const m = DURATION.exec(l);
        if (m) lifetimes.push({ doc, line: i, value: durationLabel(months(m)), months: months(m) });
      }
    });
  }
  const values = [...new Set(lifetimes.map((l) => String(l.months)))];
  if (values.length > 1) {
    const counts = values.map((v) => [v, lifetimes.filter((l) => String(l.months) === v).length] as const).sort((a, b) => b[1] - a[1]);
    const reference = lifetimes.find((l) => String(l.months) === counts[0]![0])!;
    for (const odd of lifetimes.filter((l) => String(l.months) !== counts[0]![0])) {
      findings.push(
        finding({
          checkId: "M-07",
          severity: "medium",
          kind: "inconsistent",
          fieldType: "lifetime",
          subjectKey: `${name(odd.doc)}:lifetime`,
          title: `${name(odd.doc)} gives the expected lifetime as ${odd.value}; ${name(reference.doc)} says ${reference.value}`,
          message: `${docLabel(odd.doc)} states "${documentLines(odd.doc).lines[odd.line]}". Most documents give ${reference.value}. The lifetime must be the same in the IFU, implant card, risk file and CER (Annex I 6; Art. 18(1)(c)).`,
          referenceValue: reference.value,
          citations: [citeLine(odd.doc, odd.line, "deviation", { value: odd.value }), citeLine(reference.doc, reference.line, "reference", { value: reference.value })],
          catalogueRefs: ["mdr:I-6", "mdr:Art.18(1)"],
        })
      );
    }
  }
  return { checkId: "M-07", findings, skipped: study ? null : "No shelf-life study." };
}

// ── M-08: software version = software documentation ────────────────────

const VERSION = /\b(?:software|firmware|app)\b[^\n]{0,30}?\bv(?:ersion)?\.?\s*(\d+(?:\.\d+){1,3})\b/i;

export function checkSoftwareVersion(ctx: CheckContext): CheckRunResult {
  if (!ctx.scope.flags.includes("software")) return { checkId: "M-08", findings: [], skipped: "The scope has no software." };
  const docs = docBySlot(ctx, "software_lifecycle");
  if (!docs) return { checkId: "M-08", findings: [], skipped: "No software lifecycle documentation." };
  const own = documentLines(docs).lines.map((l, i) => ({ i, m: VERSION.exec(l) })).find((x) => x.m);
  if (!own) return { checkId: "M-08", findings: [], skipped: "The software documentation states no version." };
  const version = own.m![1]!;
  const findings: FindingDraft[] = [];
  for (const doc of uniqueByVersion(docsInSlots(ctx, ["ifu", "labels", "device_description", "eu_doc"]))) {
    const wrong = documentLines(doc).lines.map((l, i) => ({ i, m: VERSION.exec(l) })).filter((x) => x.m && x.m[1] !== version);
    if (wrong.length === 0) continue;
    findings.push(
      finding({
        checkId: "M-08",
        severity: "high",
        kind: "inconsistent",
        fieldType: "software_version",
        subjectKey: name(doc),
        title: `${name(doc)} names software version ${wrong[0]!.m![1]}; the software documentation is for ${version}`,
        message: `${docLabel(doc)} refers to version ${wrong[0]!.m![1]}. ${docLabel(docs)} documents version ${version}. The verified and validated version must be the one placed on the market (Annex I 17.2, Annex II 6.1(b)).`,
        referenceValue: version,
        citations: [...wrong.map((w) => citeLine(doc, w.i, "deviation", { value: w.m![1]! })), citeLine(docs, own.i, "reference", { value: version })],
        catalogueRefs: ["mdr:I-17.2", "mdr:II-6.1(b)-sw"],
      })
    );
  }
  return { checkId: "M-08", findings, skipped: null };
}

// ── M-09: implant card and patient information (Art. 18) ───────────────

const IMPLANT_CARD_ELEMENTS: { key: string; label: string; ref: string; pattern: RegExp }[] = [
  { key: "name", label: "device name", ref: "Art. 18(1)(a)", pattern: /\bdevice name\b|\bproduct name\b/i },
  { key: "serial", label: "serial or lot number", ref: "Art. 18(1)(a)", pattern: /\bserial\b|\blot\b/i },
  { key: "udi", label: "UDI", ref: "Art. 18(1)(a)", pattern: /\bUDI\b/ },
  { key: "model", label: "device model", ref: "Art. 18(1)(a)", pattern: /\bmodel\b|\bREF\b|\bcatalogue number\b/i },
  { key: "manufacturer", label: "manufacturer name and address", ref: "Art. 18(1)(a)", pattern: /\bmanufacturer\b/i },
  { key: "website", label: "manufacturer website", ref: "Art. 18(1)(a)", pattern: /https?:\/\/|\bwww\.|\bwebsite\b/i },
  { key: "warnings", label: "warnings on interference, examinations and environmental conditions (e.g. MRI)", ref: "Art. 18(1)(b)", pattern: /\bMRI?\b|\bmagnetic resonance\b|\binterfer\w*|\bwarning/i },
  { key: "lifetime", label: "expected lifetime and follow-up", ref: "Art. 18(1)(c)", pattern: /\blifetime\b|\brest of (your|the) life\b|\bstay in your body\b|\bfollow-up\b|\bcheck\b/i },
  { key: "materials", label: "materials the patient is exposed to (Annex I 23.4(u))", ref: "Art. 18(1)(d)", pattern: /\bmaterials?\b/i },
];

export function checkImplantCard(ctx: CheckContext): CheckRunResult {
  if (!ctx.scope.flags.includes("implantable")) return { checkId: "M-09", findings: [], skipped: "The scope does not include an implantable device." };
  const card = docBySlot(ctx, "implant_card");
  if (!card) return { checkId: "M-09", findings: [], skipped: "No implant card (reported by SLOT)." };
  const text = fullText(card);
  const missing = IMPLANT_CARD_ELEMENTS.filter((e) => !e.pattern.test(text));
  const findings: FindingDraft[] = missing.map((element) =>
    finding({
      checkId: "M-09",
      severity: "medium",
      kind: "incomplete",
      fieldType: "implant_card_element",
      subjectKey: `implant_card:${element.key}`,
      title: `The implant card and patient information give no ${element.label}`,
      message: `${docLabel(card)} does not give the ${element.label}, which ${element.ref} requires on the implant card or in the information supplied with an implantable device.`,
      referenceValue: null,
      citations: [citeLine(card, 0, "deviation")],
      catalogueRefs: ["mdr:Art.18(1)", ...(element.key === "materials" ? ["mdr:I-23.4(u)"] : [])],
    })
  );
  return { checkId: "M-09", findings, skipped: null };
}

// ── M-10: measuring accuracy = metrology evidence ──────────────────────

const ACCURACY = /\b(?:accura(?:cy|te)|tolerance)\b[^\n±]{0,40}±\s*(\d+(?:[.,]\d+)?)\s*(%|[A-Za-zµ/°]+)/i;
const VALUE_CELL = /^[^A-Za-z±]{0,3}±\s*(\d+(?:[.,]\d+)?)\s*(%|[A-Za-zµ/°]+)/;

/**
 * The first accuracy statement: "Accuracy: ±10 %" on one line, or a table
 * row whose cells come out as separate lines ("Output power accuracy",
 * "±10 %"). `label` widens what names the row (the evidence may say
 * "maximum deviation" or "measured error").
 */
function accuracyStatement(doc: CheckDocument, label = /\b(accura(?:cy|te)|tolerance)\b/i): { i: number; m: RegExpExecArray } | null {
  const lines = documentLines(doc).lines;
  for (let i = 0; i < lines.length; i += 1) {
    const inline = ACCURACY.exec(lines[i]!);
    if (inline) return { i, m: inline };
    if (!label.test(lines[i]!)) continue;
    // A row label, then its value cell within the next few cells (a unit cell may sit between).
    for (let j = i + 1; j <= Math.min(lines.length - 1, i + 3); j += 1) {
      const cell = VALUE_CELL.exec(lines[j]!);
      if (cell) return { i: j, m: cell };
      if (/[a-z]{4,}/i.test(lines[j]!) && !/^\(?[A-Za-zµ%/° ]{1,12}\)?$/.test(lines[j]!)) break;
    }
  }
  return null;
}

export function checkMeasuringAccuracy(ctx: CheckContext): CheckRunResult {
  if (!ctx.scope.flags.includes("measuring")) return { checkId: "M-10", findings: [], skipped: "The scope has no measuring function." };
  const ifu = docBySlot(ctx, "ifu");
  const report = docBySlot(ctx, "measuring_accuracy");
  if (!ifu) return { checkId: "M-10", findings: [], skipped: "No IFU." };
  const claim = accuracyStatement(ifu);
  const findings: FindingDraft[] = [];
  if (!claim) {
    findings.push(
      finding({
        checkId: "M-10",
        severity: "medium",
        kind: "missing",
        fieldType: "accuracy_claim",
        subjectKey: "ifu:accuracy",
        title: "The IFU states no accuracy for the measuring function",
        message: `The scope includes a measuring function. ${docLabel(ifu)} does not state its accuracy limits (Annex I 15.1, 23.4(h)).`,
        referenceValue: null,
        citations: [citeLine(ifu, 0, "deviation")],
        catalogueRefs: ["mdr:I-15.1", "mdr:I-23.4(h)"],
      })
    );
    return { checkId: "M-10", findings, skipped: null };
  }
  const evidence = report ? accuracyStatement(report, /\b(accura(?:cy|te)|tolerance|deviation|measured error|max(?:imum)? error)\b/i) : null;
  if (!report || !evidence) return { checkId: "M-10", findings, skipped: "No measuring accuracy evidence to compare with." };
  const claimed = parseNumber(claim.m![1]!.replace(",", "."));
  const shown = parseNumber(evidence.m![1]!.replace(",", "."));
  if (claimed != null && shown != null && (claimed < shown || claim.m![2] !== evidence.m![2])) {
    findings.push(
      finding({
        checkId: "M-10",
        severity: "high",
        kind: "unsupported_claim",
        fieldType: "accuracy_claim",
        subjectKey: "ifu:accuracy",
        title: `The IFU claims accuracy ±${claim.m![1]} ${claim.m![2]}; the metrology evidence shows ±${evidence.m![1]} ${evidence.m![2]}`,
        message: `${docLabel(ifu)} states "${documentLines(ifu).lines[claim.i]}". ${docLabel(report)} shows "${documentLines(report).lines[evidence.i]}". The accuracy claimed must be the one demonstrated (Annex I 15.1, Annex II 6.2(f)).`,
        referenceValue: `±${evidence.m![1]} ${evidence.m![2]}`,
        citations: [citeLine(ifu, claim.i, "deviation"), citeLine(report, evidence.i, "reference")],
        catalogueRefs: ["mdr:I-15.1", "mdr:II-6.2(f)"],
      })
    );
  }
  return { checkId: "M-10", findings, skipped: null };
}
