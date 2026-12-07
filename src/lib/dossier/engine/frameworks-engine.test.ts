import { describe, expect, it } from "vitest";
import { inFrameworks } from "@/lib/dossier/engine/run";
import type { FindingDraft } from "@/lib/dossier/engine/types";
import { runLiveChecks } from "@/lib/dossier/eval/live-checks";
import { replayLlmRunner } from "@/lib/dossier/eval/llm-replay";
import { MOCK_DOSSIER_SCOPE } from "@/lib/dossier/eval/mock-dossier";

const draft = (overrides: Partial<FindingDraft> = {}): FindingDraft => ({
  checkId: "LBL",
  severity: "medium",
  kind: "inconsistent",
  method: "rule",
  needsExpert: false,
  fieldType: "storage_temperature",
  subjectKey: "ND-LB-202",
  title: "t",
  message: "m",
  referenceValue: null,
  citations: [],
  catalogueRefs: ["G-20.2(e)"],
  ...overrides,
});

describe("findings in the dossier's frameworks", () => {
  it("leaves an EU-only dossier's findings as the check wrote them", () => {
    expect(inFrameworks(draft(), ["ivdr", "us"], ["ivdr"])).toMatchObject({ markets: ["eu"], catalogueRefs: ["G-20.2(e)"] });
  });

  it("gives a shared check both markets, and an EU-only check the EU", () => {
    expect(inFrameworks(draft(), ["ivdr", "us"], ["ivdr", "us"]).markets).toEqual(["eu", "us"]);
    expect(inFrameworks(draft({ checkId: "C-01" }), ["ivdr"], ["ivdr", "us"]).markets).toEqual(["eu"]);
  });

  it("swaps IVDR refs for their US equivalents when the dossier is not on the EU market", () => {
    expect(inFrameworks(draft(), ["ivdr", "us"], ["us"])).toMatchObject({ markets: ["us"], catalogueRefs: ["us:809.10(a)(4)"] });
  });

  it("cites both catalogues when both markets are on", () => {
    expect(inFrameworks(draft({ catalogueRefs: ["G-20.2(k)", "G-20.4.1(k)"] }), ["ivdr", "us"], ["ivdr", "us"])).toMatchObject({
      markets: ["eu", "us"],
      catalogueRefs: ["G-20.2(k)", "G-20.4.1(k)", "us:809.10(a)(5)", "us:809.10(b)(5)(iv)"],
    });
  });

  it("keeps a shared-check finding that rests only on EU artefacts in the EU, and drops it from a US-only dossier", () => {
    const docOnly = draft({ checkId: "C-03", catalogueRefs: ["LA-DoC"] });
    expect(inFrameworks(docOnly, ["ivdr", "us"], ["ivdr", "us"])).toMatchObject({ markets: ["eu"], catalogueRefs: ["LA-DoC"] });
    expect(inFrameworks(docOnly, ["ivdr", "us"], ["us"]).markets).toEqual([]);
  });

  it("treats an IVDR ref the crosswalk has not reviewed as applying to both", () => {
    expect(inFrameworks(draft({ catalogueRefs: ["G-17.1"] }), ["ivdr", "us"], ["ivdr", "us"]).markets).toEqual(["eu", "us"]);
  });

  it("keeps a market the check set itself", () => {
    expect(inFrameworks(draft({ markets: ["eu"] }), ["ivdr", "us"], ["ivdr", "us"]).markets).toEqual(["eu"]);
  });

  it("leaves out checks of frameworks the dossier is not checked against", async () => {
    const { engine } = await runLiveChecks("v1", replayLlmRunner(), { ...MOCK_DOSSIER_SCOPE, marketsEu: false, marketsUs: true });
    // IVDR-only checks are not part of a US-only run at all.
    expect(engine.runs.some((r) => r.checkId === "C-01")).toBe(false);
    expect(engine.findings.some((f) => f.checkId === "C-01" || f.checkId === "C-13")).toBe(false);
    expect(engine.findings.every((f) => f.markets?.join() === "us")).toBe(true);
  });
});

describe("US for medical devices other than IVDs (plan 2, P22)", () => {
  it("cites 21 CFR 801, not 809.10, for a medical device", () => {
    const md = inFrameworks(draft({ catalogueRefs: ["G-20.2(k)"] }), ["ivdr", "mdr", "us"], ["mdr", "us"], "md");
    expect(md.markets).toEqual(["eu", "us"]);
    expect(md.catalogueRefs.filter((r) => r.startsWith("us:"))).toEqual(["us:801.5"]);
    const ivd = inFrameworks(draft({ catalogueRefs: ["G-20.2(k)"] }), ["ivdr", "us"], ["us"], "ivd");
    expect(ivd.catalogueRefs).toEqual(["us:809.10(a)(5)"]);
  });

  it("drops the US market when the only US equivalent is an IVD row", () => {
    expect(inFrameworks(draft(), ["ivdr", "mdr", "us"], ["mdr", "us"], "md").markets).toEqual(["eu"]);
  });
});
