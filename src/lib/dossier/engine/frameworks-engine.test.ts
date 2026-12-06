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

  it("drops IVDR refs when the dossier is not on the EU market", () => {
    expect(inFrameworks(draft(), ["ivdr", "us"], ["us"])).toMatchObject({ markets: ["us"], catalogueRefs: [] });
  });

  it("keeps a market the check set itself", () => {
    expect(inFrameworks(draft({ markets: ["eu"] }), ["ivdr", "us"], ["ivdr", "us"]).markets).toEqual(["eu"]);
  });

  it("skips checks of frameworks the dossier is not checked against, and says why", async () => {
    const { engine } = await runLiveChecks("v1", replayLlmRunner(), { ...MOCK_DOSSIER_SCOPE, marketsEu: false, marketsUs: true });
    const c01 = engine.runs.find((r) => r.checkId === "C-01")!;
    expect(c01.skipped).toBe("Applies to IVDR only.");
    expect(engine.findings.some((f) => f.checkId === "C-01" || f.checkId === "C-13")).toBe(false);
    expect(engine.findings.every((f) => f.markets?.join() === "us")).toBe(true);
  });
});
