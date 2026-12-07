import { describe, expect, it } from "vitest";
import { findingDocNumbers, findingFingerprint } from "@/lib/dossier/engine/fingerprint";
import type { CheckDocument, FindingDraft } from "@/lib/dossier/engine/types";
import { runLiveChecks, toEvalFinding, UNSCORED_CHECK_IDS } from "@/lib/dossier/eval/live-checks";
import { replayLlmRunner } from "@/lib/dossier/eval/llm-replay";
import { MOCK_DOSSIER_ANSWER_KEY as KEY, MOCK_DOSSIER_SCOPE } from "@/lib/dossier/eval/mock-dossier";
import { findingHitsTarget } from "@/lib/dossier/eval/score-findings";
import { describeDocumentChange, diffSnapshots, type DiffFinding, type DiffSide } from "@/lib/dossier/snapshot-diff";

const toDiff = (f: FindingDraft, i: number): DiffFinding => ({
  id: String(i),
  fingerprint: findingFingerprint(f),
  checkId: f.checkId,
  severity: f.severity,
  title: f.title,
  docNumbers: findingDocNumbers(f),
  state: "open",
});
const side = (findings: FindingDraft[], documents: CheckDocument[], scope = MOCK_DOSSIER_SCOPE): DiffSide => ({
  findings: findings.map(toDiff),
  versions: documents.map((d) => ({ versionId: d.versionId, docNumber: d.docNumber, title: d.title, filename: d.filename, revision: d.revision, slots: d.slots })),
  scope,
});

describe("snapshot diff on the mock dossier (v1 → v1+v2)", () => {
  it("verifies the 19 closures, keeps open issues open, flags R-01 and the GSPR C-14 as new, reopens nothing", async () => {
    const s1 = await runLiveChecks("v1", replayLlmRunner());
    const s2 = await runLiveChecks("v1+v2", replayLlmRunner());
    const diff = diffSnapshots(side(s1.engine.findings, s1.documents), side(s2.engine.findings, s2.documents), new Set());

    const verified = new Set(diff.verified.map((v) => v.finding.fingerprint));
    const open = new Set(diff.stillOpen.map((v) => v.finding.fingerprint));
    const scored = s1.engine.findings.filter((f) => !UNSCORED_CHECK_IDS.has(f.checkId));
    const closed: string[] = [];
    for (const issue of KEY.issues) {
      const hits = scored.filter((f) => findingHitsTarget(toEvalFinding(f), issue)).map(findingFingerprint);
      expect({ id: issue.id, hits: hits.length > 0 }).toEqual({ id: issue.id, hits: true });
      // A finding can match two planted issues (the rectal-swab storage claim reads as MD-011 and MD-012):
      // a closed issue has every match verified, an open one keeps at least one match open.
      const state = issue.closedInV2
        ? hits.every((fp) => verified.has(fp)) ? "verified" : "not verified"
        : hits.some((fp) => open.has(fp)) ? "still_open" : "closed";
      expect({ id: issue.id, state }).toEqual({ id: issue.id, state: issue.closedInV2 ? "verified" : "still_open" });
      if (issue.closedInV2) closed.push(issue.id);
    }
    expect(closed).toHaveLength(19);
    const added = new Set(diff.added.map((f) => f.fingerprint));
    for (const expected of KEY.v2Expected) {
      const isNew = s2.engine.findings.some((f) => added.has(findingFingerprint(f)) && findingHitsTarget(toEvalFinding(f), expected));
      expect({ id: expected.id, isNew }).toEqual({ id: expected.id, isNew: true });
    }
    expect(diff.reopened).toEqual([]);

    // MD-011 (IFU claimed rectal swabs) closed by the IFU revision.
    const rectal = diff.verified.find((v) => v.finding.checkId === "C-06" && v.finding.title.includes("rectal swab"))!;
    expect(rectal.closedBy.map((c) => c.docNumber)).toContain("ND-LB-201");
    expect(diff.documents.filter((d) => d.change === "revised").map((d) => d.docNumber).sort()).toEqual(["ND-LB-201", "ND-QA-901", "ND-SSP-801", "ND-TD-000"]);
  }, 120_000);

  it("reopens a fingerprint that was verified earlier, and lists rejected findings as no longer raised", () => {
    const f = (fingerprint: string, state = "open"): DiffFinding => ({ id: fingerprint, fingerprint, checkId: "C-01", severity: "high", title: fingerprint, docNumbers: [], state });
    const empty = { versions: [], scope: MOCK_DOSSIER_SCOPE };
    const diff = diffSnapshots({ ...empty, findings: [f("a", "rejected"), f("b")] }, { ...empty, findings: [f("c")] }, new Set(["c"]));
    expect(diff.reopened.map((x) => x.fingerprint)).toEqual(["c"]);
    expect(diff.noLongerRaised.map((x) => x.fingerprint)).toEqual(["a"]);
    expect(diff.verified.map((x) => x.finding.fingerprint)).toEqual(["b"]);
  });

  it("flags a revised IFU as a possible significant change for a legacy device, and lists scope changes", async () => {
    const v = (versionId: string, revision: string) => ({ versionId, docNumber: "ND-LB-201", title: "IFU", filename: "ifu.docx", revision, slots: ["ifu"] });
    const legacy = { ...MOCK_DOSSIER_SCOPE, legacyStatus: "directive_certificate" as const };
    const diff = diffSnapshots(
      { findings: [], versions: [v("1", "C")], scope: MOCK_DOSSIER_SCOPE },
      { findings: [], versions: [v("2", "E")], scope: legacy },
      new Set()
    );
    expect(diff.significantChange).toHaveLength(1);
    expect(diff.scopeChanges.map((c) => c.label)).toEqual(["Legacy status"]);
  });
});

describe("describeDocumentChange", () => {
  const base = { key: "ND-LB-201", docNumber: "ND-LB-201", title: "IFU" };
  it("names revisions, additions, removals and same-revision replacements", () => {
    expect(
      describeDocumentChange({ ...base, change: "revised", from: { filename: "a.docx", revision: "C" }, to: { filename: "b.docx", revision: "E" } })
    ).toBe("ND-LB-201 rev C → rev E");
    expect(describeDocumentChange({ ...base, change: "added", from: null, to: { filename: "b.docx", revision: "A" } })).toBe("ND-LB-201 added");
    expect(
      describeDocumentChange({ key: "file:x.pdf", docNumber: null, title: null, change: "removed", from: { filename: "x.pdf", revision: null }, to: null })
    ).toBe("x.pdf removed");
    expect(
      describeDocumentChange({ ...base, change: "revised", from: { filename: "a.docx", revision: "C" }, to: { filename: "a_andrei-fixes.docx", revision: "C" } })
    ).toBe("ND-LB-201 replaced by a_andrei-fixes.docx");
  });
});

describe("scopeFieldLabel", () => {
  it("names a scope field from a validation path as the form does", async () => {
    const { scopeFieldLabel } = await import("@/lib/dossier/snapshot-diff");
    expect(scopeFieldLabel(["scope", "nbNumber"])).toBe("Notified body number");
    expect(scopeFieldLabel(["scope", "us", "productCode"])).toBe("Product code");
    expect(scopeFieldLabel(["scope", "variants", 0, "catalogueNumber"])).toBe("Variants");
    expect(scopeFieldLabel(["confirm"])).toBeNull();
  });
});
