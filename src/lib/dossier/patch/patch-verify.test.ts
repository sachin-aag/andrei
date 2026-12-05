import { describe, expect, it } from "vitest";
import { runLiveChecks } from "@/lib/dossier/eval/live-checks";
import { replayLlmRunner } from "@/lib/dossier/eval/llm-replay";
import { draftFixtureFix, evalPatchFindings, verifyFixtureFix } from "@/lib/dossier/eval/patches";
import { applyDocxPatch } from "@/lib/dossier/patch/docx-patch";

const OPTIONS = { author: "Andrei (AI-drafted)", date: "2026-12-05T12:00:00Z", comment: "AI-generated." };

describe("tracked-change fixes on the mock dossier (replayed drafts)", () => {
  it("every recorded draft applies cleanly, as span-only edits", async () => {
    const { engine, documents } = await runLiveChecks("v1", replayLlmRunner());
    const findings = evalPatchFindings(engine.findings);
    expect(findings).toHaveLength(4);
    for (const finding of findings) {
      const drafted = (await draftFixtureFix(finding, documents, replayLlmRunner()))!;
      expect({ check: finding.checkId, refused: drafted.plan.refused, dropped: drafted.plan.dropped }).toEqual({ check: finding.checkId, refused: null, dropped: [] });
      const result = applyDocxPatch(drafted.buffer, drafted.plan.edits, OPTIONS);
      expect({ check: finding.checkId, applied: result.applied, skipped: result.skipped }).toEqual({ check: finding.checkId, applied: drafted.plan.edits.length, skipped: [] });
    }
  }, 120_000);

  it("MD-011: patch the IFU, re-read it with the changes accepted, and the finding is verified with nothing new", async () => {
    const gate = await verifyFixtureFix(replayLlmRunner());
    expect(gate.plan.method).toBe("llm");
    expect(gate.plan.edits.map((e) => e.kind).sort()).toEqual(["delete_row", "replace", "replace"]);
    // Every check ran on the patched IFU (recorded model answers exist for it).
    expect(gate.after.engine.runs.filter((r) => r.error)).toEqual([]);
    expect(gate.verified).toBe(true);
    expect(gate.added).toEqual([]);
    // Rule-based findings are untouched by the patch.
    expect(gate.closed.filter((f) => f.method === "rule")).toEqual([]);
    // The rectal claim and its storage row close. Re-reading the changed IFU also re-runs the model's
    // performance extraction for the whole document, and the recorded run dropped the NG clinical
    // claim (C-12) although §12.3 was not edited: extraction drift, kept visible here on purpose.
    expect(gate.closed.map((f) => `${f.checkId} ${f.fieldType} ${f.subjectKey}`).sort()).toEqual([
      "C-06 specimen_claim rectal_swab",
      "C-06 specimen_stability rectal_swab",
      "C-12 clinical_specificity NG:ND-LB-201",
    ]);
  }, 180_000);
});
