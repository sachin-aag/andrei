import { describe, expect, it } from "vitest";
import { documentReferences } from "@/lib/dossier/engine/checks/helpers";
import { parseGsprRows } from "@/lib/dossier/engine/extract/gspr";
import { findingFingerprint } from "@/lib/dossier/engine/fingerprint";
import {
  canonicalUnit,
  normalizeIdentifier,
  parseNumber,
  parseTemperatureRange,
  percentOf,
  sameTemperatureRange,
} from "@/lib/dossier/engine/normalize";
import { documentLines } from "@/lib/dossier/engine/text";
import type { CheckDocument, FindingDraft } from "@/lib/dossier/engine/types";
import { runLiveChecks, toEvalFinding, UNSCORED_CHECK_IDS } from "@/lib/dossier/eval/live-checks";
import { replayLlmRunner } from "@/lib/dossier/eval/llm-replay";
import { MOCK_DOSSIER_ANSWER_KEY as KEY, MOCK_DOSSIER_SCOPE } from "@/lib/dossier/eval/mock-dossier";
import { scoreFindings, scoreV2Scenario } from "@/lib/dossier/eval/score-findings";

const doc = (body: string): CheckDocument => ({
  versionId: "v",
  docNumber: "ND-TD-401",
  title: "GSPR checklist",
  filename: "gspr.docx",
  revision: "B",
  issueDate: null,
  slots: ["gspr_checklist"],
  text: { body, headers: "", firstPage: body, source: "docx" },
});

describe("normalisers", () => {
  it("canonicalise formatting, never identity", () => {
    expect(parseNumber("10.0")).toBe(parseNumber("10"));
    expect(parseNumber("1,392")).toBe(1392);
    expect(canonicalUnit("CFU/µL")).not.toBe(canonicalUnit("CFU/mL"));
    expect(canonicalUnit("cfu/ml")).toBe("CFU/mL");
    expect(normalizeIdentifier(" TEST-BUDI-NDX-CTNG-O1 ")).not.toBe(normalizeIdentifier("TEST-BUDI-NDX-CTNG-01"));
    expect(sameTemperatureRange(parseTemperatureRange("−25/−15 °C")!, parseTemperatureRange("Store at −25 °C to −15 °C")!)).toBe(true);
    expect(parseTemperatureRange("2 °C – 8 °C")).toEqual({ min: 2, max: 8 });
    expect(percentOf(1219, 1221, 1)).toBe(99.8);
  });
});

describe("document text", () => {
  it("reads numbered headings and skips values that look like them", () => {
    const view = documentLines(doc(["Title", "1 Scope", "2 Results", "LoD CT", "10 IFU/mL", "15 CT serovars detected.", "3 Conclusions"].join("\n")));
    expect(view.sections.map((s) => s.heading)).toEqual(["1 Scope", "2 Results", "3 Conclusions"]);
  });

  it("finds controlled-document citations with revision and sections", () => {
    const refs = documentReferences("ND-RM-501 rev 2 §4; ND-LB-201 rev D §8 and ND-AP-611 rev 2 §4–§5; SOP-RM-01", new Set(["ND-"]));
    expect(refs.map((r) => [r.docNumber, r.revision, r.sections])).toEqual([
      ["ND-RM-501", "2", ["4"]],
      ["ND-LB-201", "D", ["8"]],
      ["ND-AP-611", "2", ["4", "5"]],
    ]);
  });

  it("parses GSPR rows, including N/A rows whose justification cell is empty", () => {
    const rows = parseGsprRows(
      doc(
        [
          "3 Checklist",
          "GSPR (Annex I)", "Applies", "Method", "Standard / CS / other", "Evidence (doc, rev, section)", "Justification if N/A",
          "1", "Y", "Risk management", "EN ISO 14971", "ND-RM-501 rev 2 §3",
          "15", "N/A", "—", "—", "—",
          "16", "N/A", "—", "—", "—", "Kit contains no software.",
          "4 Common specifications",
        ].join("\n")
      )
    );
    expect(rows.map((r) => [r.key, r.applies, r.evidence, r.justification])).toEqual([
      ["1", "yes", "ND-RM-501 rev 2 §3", ""],
      ["15", "no", "", ""],
      ["16", "no", "", "Kit contains no software."],
    ]);
  });

  it("fingerprints by check, field, subject and deviating documents — not by values", () => {
    const base: FindingDraft = {
      checkId: "C-11", severity: "high", kind: "inconsistent", method: "llm", needsExpert: false,
      fieldType: "lod", subjectKey: "CT", title: "a", message: "a", referenceValue: "10 IFU/mL", catalogueRefs: [],
      citations: [{ versionId: "1", docNumber: "ND-SSP-801", filename: "", section: null, quote: "5 IFU/mL", role: "deviation" }],
    };
    const changed = { ...base, title: "b", referenceValue: "12 IFU/mL", citations: [...base.citations, { ...base.citations[0]!, docNumber: "ND-AP-611", role: "reference" as const }] };
    expect(findingFingerprint(changed)).toBe(findingFingerprint(base));
  });
});

describe("checks on the mock dossier (replayed LLM)", () => {
  it("S1: no near-miss false positives, and every check meets its target", async () => {
    const { engine } = await runLiveChecks("v1", replayLlmRunner());
    const findings = engine.findings.filter((f) => !UNSCORED_CHECK_IDS.has(f.checkId)).map(toEvalFinding);
    const score = scoreFindings(KEY, findings);
    expect(score.nearMissHits).toEqual([]);
    const row = (id: string) => score.perCheck.find((c) => c.checkId === id)!;
    expect(row("C-14")).toMatchObject({ found: 4, falsePositives: 0 });
    // Every planted issue found, nothing else (Module 6 targets: rule P/R ≥ 0.95, LLM P ≥ 0.85 / R ≥ 0.80).
    // Release 2 (CP2b) too: C-08, C-09, C-10, C-12, C-16.
    for (const id of ["C-01", "C-02", "C-03", "C-04", "C-05", "C-06", "C-07", "C-08", "C-09", "C-10", "C-11", "C-12", "C-13", "C-14", "C-15", "C-16", "COMP", "LBL"]) {
      expect({ id, recall: row(id).recall, falsePositives: row(id).falsePositives }).toEqual({ id, recall: 1, falsePositives: 0 });
    }
    expect(engine.runs.filter((r) => r.error)).toEqual([]);
  }, 60_000);

  it("C-02 learns UDI-DI and REF shapes from the documents when the scope has no variant list", async () => {
    const { engine } = await runLiveChecks("v1", null, { ...MOCK_DOSSIER_SCOPE, variants: [] });
    const score = scoreFindings(KEY, engine.findings.filter((f) => f.checkId === "C-02").map(toEvalFinding));
    expect(score.foundIssueIds.sort()).toEqual(["MD-003", "MD-004"]);
    expect(score.falsePositiveIndexes).toEqual([]);
  }, 60_000);

  it("S2: the v1 → v2 scenario passes (19 closures, open issues stay open, R-01 and the consequential C-14 are new)", async () => {
    const { engine } = await runLiveChecks("v1+v2", replayLlmRunner());
    const v2 = scoreV2Scenario(KEY, engine.findings.map(toEvalFinding));
    const rows = new Map(v2.rows.map((r) => [r.id, r.ok]));
    expect(rows.get("MD-029")).toBe(true);
    expect(rows.get("MD-031")).toBe(true);
    expect(rows.get("V2-C14")).toBe(true);
    expect(rows.get("MD-028")).toBe(true);
    // R-01: v2 changed the IFU CT LoD to 100 IFU/mL.
    expect(rows.get("R-01")).toBe(true);
    expect(v2.pass).toBe(true);
  }, 60_000);
});
