import { describe, expect, it } from "vitest";
import { checkRunsChange, diffSummaryInput, diffSummarySchema, rulesDiffSummary, type DiffSummaryFacts } from "@/lib/dossier/diff-summary";
import type { DiffFinding, SnapshotDiff } from "@/lib/dossier/snapshot-diff";

const f = (checkId: string, title: string): DiffFinding => ({ id: title, fingerprint: title, checkId, severity: "high", title, docNumbers: [], state: "open" });
const empty: SnapshotDiff = { verified: [], stillOpen: [], added: [], reopened: [], noLongerRaised: [], documents: [], scopeChanges: [], significantChange: [] };
const noChecks = { newChecks: [], droppedChecks: [], ruleSetChanged: null, catalogueChanged: null };
const facts = (diff: Partial<SnapshotDiff>, extra: Partial<DiffSummaryFacts> = {}): DiffSummaryFacts => ({ from: "S1", to: "S2", diff: { ...empty, ...diff }, textChanges: [], checks: noChecks, ...extra });

describe("snapshot change summary", () => {
  it("lists the checks that ran in one snapshot only, and engine updates", () => {
    const run = (checkId: string, skipped: string | null = null) => ({ checkId, skipped, error: null });
    expect(
      checkRunsChange(
        { checkRuns: [run("C-01"), run("US-04", "US market off")], ruleSetVersion: "r1", catalogueVersion: "c1" },
        { checkRuns: [run("C-01"), run("US-04")], ruleSetVersion: "r2", catalogueVersion: "c1" }
      )
    ).toEqual({ newChecks: ["US-04"], droppedChecks: [], ruleSetChanged: { from: "r1", to: "r2" }, catalogueChanged: null });
  });

  it("explains new findings with no document change by the checks that ran for the first time", () => {
    const summary = rulesDiffSummary(facts({ added: [f("US-04", "ND-LB-201 has no intended use section")], stillOpen: [] }, { checks: { ...noChecks, newChecks: ["US-04"] } }));
    expect(summary.source).toBe("rules");
    expect(summary.headline).toBe("No documents changed; findings: 1 new.");
    expect(summary.points.join(" ")).toContain("1 check ran for the first time (US-04)");
  });

  it("names revised documents and the findings they closed", () => {
    const summary = rulesDiffSummary(
      facts({
        verified: [{ finding: f("C-01", "Basic UDI-DI differs on the label"), closedBy: [] }],
        documents: [{ key: "ND-LB-201", docNumber: "ND-LB-201", title: "Label", change: "revised", from: { filename: "a.docx", revision: "A" }, to: { filename: "b.docx", revision: "B" } }],
      })
    );
    expect(summary.headline).toBe("1 document revised; findings: 1 verified.");
    expect(summary.points[0]).toContain("ND-LB-201");
    expect(summary.points[1]).toBe("Closed: Basic UDI-DI differs on the label.");
  });

  it("gives the model the text that changed, capped per document", () => {
    const input = diffSummaryInput(
      facts({}, { textChanges: [{ docNumber: "ND-LB-201", title: "Label", removed: ["Store at 2–8 °C"], added: Array.from({ length: 20 }, (_, i) => `line ${i}`) }] })
    );
    expect(input).toContain("Text changed in ND-LB-201:");
    expect(input).toContain("removed: Store at 2–8 °C");
    expect(input).toContain("… and 8 more");
  });

  it("accepts a headline with up to six points", () => {
    expect(diffSummarySchema.safeParse({ headline: "h", points: ["a", "b"] }).success).toBe(true);
    expect(diffSummarySchema.safeParse({ headline: "h", points: Array(7).fill("a") }).success).toBe(false);
  });
});
