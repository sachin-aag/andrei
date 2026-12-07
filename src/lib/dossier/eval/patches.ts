import fs from "node:fs";
import path from "node:path";
import type { CheckDocument, FindingDraft, LlmRunner } from "@/lib/dossier/engine/types";
import { MOCK_DOSSIER_DIR } from "@/lib/dossier/eval/mock-dossier";
import { listDocxParagraphs } from "@/lib/dossier/patch/docx-patch";
import { draftPatch, referenceCitations, type PatchPlan } from "@/lib/dossier/patch/draft";

/**
 * Findings on the mock dossier whose fixes the eval drafts (and records,
 * with --record), so tests and E2E can replay them: MD-011 (IFU claims
 * rectal swabs), the SSP's CT LoD and the label storage temperature.
 */
export const EVAL_PATCH_FINDINGS: { checkId: string; fieldType: string; subjectKey: string }[] = [
  { checkId: "C-06", fieldType: "specimen_claim", subjectKey: "rectal_swab" },
  { checkId: "C-11", fieldType: "limit_of_detection", subjectKey: "CT:ND-SSP-801" },
  { checkId: "LBL", fieldType: "storage_temperature", subjectKey: "ND-LB-202" },
  { checkId: "C-03", fieldType: "trade_name", subjectKey: "ND-QA-901" },
];

export function fixtureBuffer(document: Pick<CheckDocument, "filename">): Buffer | null {
  for (const version of ["v1", "v2"]) {
    const file = path.join(MOCK_DOSSIER_DIR, version, document.filename);
    if (fs.existsSync(file)) return fs.readFileSync(file);
  }
  return null;
}

/** Drafts the fix for one finding against the fixture DOCX of its deviating document (all references chosen). */
export async function draftFixtureFix(finding: FindingDraft, documents: CheckDocument[], llm: LlmRunner | null): Promise<{ plan: PatchPlan; buffer: Buffer; document: CheckDocument } | null> {
  const deviation = finding.citations.find((c) => c.role === "deviation");
  const document = documents.find((d) => d.versionId === deviation?.versionId);
  const buffer = document && fixtureBuffer(document);
  if (!document || !buffer) return null;
  const plan = await draftPatch({
    finding,
    target: { docNumber: document.docNumber, filename: document.filename, paragraphs: listDocxParagraphs(buffer) },
    references: referenceCitations(finding.citations, deviation ?? null),
    llm,
  });
  return { plan, buffer, document };
}

export function evalPatchFindings(findings: FindingDraft[]): FindingDraft[] {
  return EVAL_PATCH_FINDINGS.flatMap((key) => findings.filter((f) => f.checkId === key.checkId && f.fieldType === key.fieldType && f.subjectKey === key.subjectKey));
}

/**
 * P9 gate: apply the MD-011 fix to the IFU, re-read it with the changes
 * accepted (as a re-upload would) and run every check again.
 */
export async function verifyFixtureFix(llm: LlmRunner | null) {
  const { runLiveChecks } = await import("@/lib/dossier/eval/live-checks");
  const { findingFingerprint } = await import("@/lib/dossier/engine/fingerprint");
  const { docxVersionText } = await import("@/lib/dossier/docx-text");
  const { applyDocxPatch } = await import("@/lib/dossier/patch/docx-patch");
  const { MOCK_DOSSIER_SCOPE } = await import("@/lib/dossier/eval/mock-dossier");
  const baseline = await runLiveChecks("v1", llm);
  const md011 = baseline.engine.findings.find((f) => f.checkId === "C-06" && f.fieldType === "specimen_claim" && f.subjectKey === "rectal_swab");
  if (!md011) throw new Error("MD-011 finding not raised on v1");
  const drafted = await draftFixtureFix(md011, baseline.documents, llm);
  if (!drafted) throw new Error("No fixture for the IFU");
  const patched = applyDocxPatch(drafted.buffer, drafted.plan.edits, { author: "Andrei (AI-drafted)", date: "2026-12-05T12:00:00Z", comment: "AI-generated." });
  const text = await docxVersionText(patched.buffer);
  const after = await runLiveChecks("v1", llm, MOCK_DOSSIER_SCOPE, (documents) =>
    documents.map((d) => (d.versionId === drafted.document.versionId ? { ...d, text } : d))
  );
  const before = new Set(baseline.engine.findings.map(findingFingerprint));
  const now = new Set(after.engine.findings.map(findingFingerprint));
  return {
    md011,
    plan: drafted.plan,
    patched,
    after,
    verified: !now.has(findingFingerprint(md011)),
    closed: baseline.engine.findings.filter((f) => !now.has(findingFingerprint(f))),
    added: after.engine.findings.filter((f) => !before.has(findingFingerprint(f))),
  };
}
