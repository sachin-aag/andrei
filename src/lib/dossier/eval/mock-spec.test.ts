import { describe, expect, it } from "vitest";
import { TOY_DOSSIER_SPEC } from "@/lib/dossier/__fixtures__/toy-dossier/spec";
import { toEvalFinding } from "@/lib/dossier/eval/live-checks";
import { answerKeyFromSpec, renderMockDocx } from "@/lib/dossier/eval/mock-spec";
import { scoreFindings } from "@/lib/dossier/eval/score-findings";
import { scoreOnboarding } from "@/lib/dossier/eval/score-onboarding";
import { runSpecChecks, runSpecOnboarding } from "@/lib/dossier/eval/spec-checks";
import { slotLabelsFromSpec } from "@/lib/dossier/eval/mock-spec";

describe("mock-dossier generator", () => {
  it("renders the same bytes twice", () => {
    for (const doc of TOY_DOSSIER_SPEC.documents) expect(renderMockDocx(doc).equals(renderMockDocx(doc))).toBe(true);
  });

  it("sorts the toy dossier into its slots with doc control read", async () => {
    const { predictions } = await runSpecOnboarding(TOY_DOSSIER_SPEC);
    const labels = slotLabelsFromSpec(TOY_DOSSIER_SPEC);
    const score = scoreOnboarding(labels, predictions, "v1", []);
    expect(score.slotMacroF1).toBe(1);
    expect(score.metadata).toEqual({ docNumber: 1, revision: 1, issueDate: 1 });
  });

  it("finds both planted issues and does not hit the near miss", async () => {
    const { engine } = await runSpecChecks(TOY_DOSSIER_SPEC);
    const { key } = answerKeyFromSpec(TOY_DOSSIER_SPEC);
    const score = scoreFindings(key, engine.findings.filter((f) => f.checkId !== "SLOT").map(toEvalFinding));
    expect(score.missedIssueIds).toEqual([]);
    expect(score.nearMissHits).toEqual([]);
  });
});

describe("generated keys are committed", () => {
  it("matches the spec for every generated mock (regenerate with scripts/dossier/generate-mock.ts)", async () => {
    const fs = await import("node:fs");
    const { generatedKeys } = await import("../../../../scripts/dossier/generate-mock");
    const { MOCK_SPECS } = await import("@/lib/dossier/eval/mock-specs");
    for (const spec of Object.values(MOCK_SPECS)) {
      for (const [file, text] of Object.entries(generatedKeys(spec))) {
        expect(fs.readFileSync(`src/lib/dossier/__fixtures__/${spec.name}/${file}`, "utf8"), `${spec.name}/${file}`).toBe(text);
      }
    }
  });
});

describe("US mock (plan 2, P11)", () => {
  it("sorts every US document into its slots with doc control read", async () => {
    const { US_MOCK_SPEC } = await import("@/lib/dossier/__fixtures__/mock-us/spec");
    const { requiredSlots } = await import("@/lib/dossier/catalogue/slots");
    const { applicabilityScopeOf } = await import("@/lib/dossier/scope");
    const { predictions } = await runSpecOnboarding(US_MOCK_SPEC);
    const required = requiredSlots(applicabilityScopeOf(US_MOCK_SPEC.scope)).map((s) => s.key);
    const score = scoreOnboarding(slotLabelsFromSpec(US_MOCK_SPEC), predictions, "v1", required);
    expect(score.slotMacroF1).toBe(1);
    expect(score.autoAcceptPrecision).toBe(1);
    expect(score.metadata).toEqual({ docNumber: 1, revision: 1, issueDate: 1 });
    // Every required US slot is filled.
    const filled = new Set(predictions.flatMap((p) => p.slots));
    expect(required.filter((slot) => !filled.has(slot))).toEqual([]);
  });

  it("keeps held-out issues apart from planted ones", async () => {
    const { US_MOCK_SPEC } = await import("@/lib/dossier/__fixtures__/mock-us/spec");
    const ids = [...US_MOCK_SPEC.issues, ...US_MOCK_SPEC.heldOut].map((i) => i.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const issue of [...US_MOCK_SPEC.issues, ...US_MOCK_SPEC.heldOut]) {
      for (const doc of issue.docNumbers) expect(US_MOCK_SPEC.documents.some((d) => d.docNumber === doc), `${issue.id} → ${doc}`).toBe(true);
    }
  });
});

describe("US checks on the US mock (plan 2, P12)", () => {
  it("finds every planted issue (no model), hits no near miss, and reports held-out recall", async () => {
    const { US_MOCK_SPEC } = await import("@/lib/dossier/__fixtures__/mock-us/spec");
    const { engine } = await runSpecChecks(US_MOCK_SPEC);
    const { key, heldOut } = answerKeyFromSpec(US_MOCK_SPEC);
    const evalFindings = engine.findings.filter((f) => f.checkId !== "SLOT").map(toEvalFinding);
    const planted = scoreFindings(key, evalFindings);
    expect(planted.missedIssueIds).toEqual([]);
    expect(planted.nearMissHits).toEqual([]);
    const all = scoreFindings({ ...key, issues: [...key.issues, ...heldOut] }, evalFindings);
    // Every finding is a planted or held-out issue.
    expect(all.falsePositiveIndexes).toEqual([]);
    // Held-out, rules only (C-06 needs the model; label dates and the summary checklist have no check yet).
    const held = scoreFindings(key, evalFindings, heldOut);
    expect(held.foundIssueIds).toEqual(["US-H03", "US-H04", "US-H05"]);
    expect(held.missedIssueIds).toEqual(["US-H01", "US-H02", "US-H06"]);
    // Every finding cites FDA requirements only (US-only dossier).
    for (const f of engine.findings) expect(f.markets).toEqual(["us"]);
    for (const f of engine.findings) for (const ref of f.catalogueRefs) expect(ref.startsWith("us:"), `${f.checkId} ${ref}`).toBe(true);
  });
});

describe("MDR mock (plan 2, P18)", () => {
  it("sorts every MDR document into MDR slots with doc control read; only the planted usability file is missing", async () => {
    const { MDR_MOCK_SPEC } = await import("@/lib/dossier/__fixtures__/mock-mdr/spec");
    const { requiredSlots } = await import("@/lib/dossier/catalogue/slots");
    const { applicabilityScopeOf } = await import("@/lib/dossier/scope");
    const { predictions } = await runSpecOnboarding(MDR_MOCK_SPEC);
    const required = requiredSlots(applicabilityScopeOf(MDR_MOCK_SPEC.scope)).map((s) => s.key);
    const score = scoreOnboarding(slotLabelsFromSpec(MDR_MOCK_SPEC), predictions, "v1", required);
    expect(score.slotMacroF1).toBe(1);
    expect(score.autoAcceptPrecision).toBe(1);
    expect(score.metadata).toEqual({ docNumber: 1, revision: 1, issueDate: 1 });
    const filled = new Set(predictions.flatMap((p) => p.slots));
    expect(required.filter((slot) => !filled.has(slot))).toEqual(MDR_MOCK_SPEC.expectedMissingSlots);
  });

  it("keeps held-out issues apart from planted ones", async () => {
    const { MDR_MOCK_SPEC } = await import("@/lib/dossier/__fixtures__/mock-mdr/spec");
    const all = [...MDR_MOCK_SPEC.issues, ...MDR_MOCK_SPEC.heldOut];
    expect(new Set(all.map((i) => i.id)).size).toBe(all.length);
    for (const issue of all) for (const doc of issue.docNumbers) expect(MDR_MOCK_SPEC.documents.some((d) => d.docNumber === doc), `${issue.id} → ${doc}`).toBe(true);
  });
});

describe("carry-over checks on the MDR mock (plan 2, P19)", () => {
  it("finds the planted identity, class, CE, GSPR, revision, storage and slot issues, citing the MDR only", async () => {
    const { MDR_MOCK_SPEC } = await import("@/lib/dossier/__fixtures__/mock-mdr/spec");
    const { engine } = await runSpecChecks(MDR_MOCK_SPEC);
    const carryOver = engine.findings.filter((f) => !f.checkId.startsWith("M-"));
    expect(carryOver.map((f) => f.title).sort()).toEqual(
      [
        "ND-MD-204 gives Basic UDI-DI '426000012VFCAGEPEEK7Y'; the scope says '426000012VFCAGEPEEK7X'",
        "ND-MD-202: VF-1210 carries UDI-DI 04260000120039; the variant list gives 04260000120032",
        "ND-MD-301 states Class IIb; the device is Class III",
        "ND-MD-202 shows 'CE 9990'; the notified body is 9999",
        "GSPR 11.8 is marked N/A with no justification",
        "ND-MD-401 cites ND-MD-604 rev 1; current is rev 2",
        "ND-MD-202 shows storage 5 °C to 40 °C; the IFU says 5 °C to 30 °C",
        "Usability engineering file (IEC 62366-1): no document",
        // Held-out MDR-H05 and MDR-H06 (written before the checks were narrowed to MDR).
        "ND-MD-301 names the device 'VertaFix Interbody Cage'",
        'The PMS plan updates the PSUR "every two years"; class III needs it at least annually',
      ].sort()
    );
    for (const f of carryOver) {
      expect(f.markets).toEqual(["eu"]);
      expect(f.catalogueRefs.length, f.title).toBeGreaterThan(0);
      expect(f.catalogueRefs.every((ref) => ref.startsWith("mdr:")), f.catalogueRefs.join()).toBe(true);
    }
    // IVD-only checks are not part of an MDR run.
    expect(engine.runs.map((r) => r.checkId)).not.toEqual(expect.arrayContaining(["C-06"]));
    for (const id of ["C-06", "C-10", "C-11", "C-12", "C-17"]) expect(engine.runs.some((r) => r.checkId === id), id).toBe(false);
  });
});

describe("MDR checks on the MDR mock (plan 2, P20–P21)", () => {
  it("finds every planted issue (no model), hits no near miss, and reports held-out recall", async () => {
    const { MDR_MOCK_SPEC } = await import("@/lib/dossier/__fixtures__/mock-mdr/spec");
    const { engine } = await runSpecChecks(MDR_MOCK_SPEC);
    const { key, heldOut } = answerKeyFromSpec(MDR_MOCK_SPEC);
    const evalFindings = engine.findings.map(toEvalFinding);
    const planted = scoreFindings(key, evalFindings);
    expect(planted.missedIssueIds).toEqual([]);
    expect(planted.nearMissHits).toEqual([]);
    const all = scoreFindings({ ...key, issues: [...key.issues, ...heldOut] }, evalFindings);
    expect(all.falsePositiveIndexes.map((i) => engine.findings[i]!.title)).toEqual([]);
    const held = scoreFindings(key, evalFindings, heldOut);
    expect(held.foundIssueIds).toEqual(["MDR-H01", "MDR-H05", "MDR-H06"]);
    expect(held.missedIssueIds).toEqual(["MDR-H02", "MDR-H03", "MDR-H04"]);
    expect(engine.findings.some((f) => f.checkId === "SLOT" && f.subjectKey === "usability")).toBe(true);
    for (const f of engine.findings) for (const ref of f.catalogueRefs) expect(ref.startsWith("mdr:"), `${f.checkId} ${ref}`).toBe(true);
  });
});
