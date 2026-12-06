import { describe, expect, it } from "vitest";
import { US_MOCK_SPEC } from "@/lib/dossier/__fixtures__/mock-us/spec";
import { performanceClaims, phraseDiff } from "@/lib/dossier/engine/checks/us";
import type { CheckDocument } from "@/lib/dossier/engine/types";
import type { MockSpec } from "@/lib/dossier/eval/mock-spec";
import { runSpecChecks } from "@/lib/dossier/eval/spec-checks";

const doc = (body: string): CheckDocument => ({
  versionId: "v",
  docNumber: "X-1",
  title: "X",
  filename: "x.docx",
  revision: null,
  issueDate: null,
  slots: ["ifu"],
  text: { body, headers: "", firstPage: body, source: "docx" },
});

describe("US check parsers", () => {
  it("phraseDiff reports added and left-out phrases, ignoring case and spacing", () => {
    expect(phraseDiff("Detects CT in urine from symptomatic people.", "detects CT in  urine and swabs from symptomatic people")).toEqual({ added: ["and swabs"], removed: [] });
    expect(phraseDiff("urine and swabs", "urine")).toEqual({ added: [], removed: ["and swabs"] });
  });

  it("reads performance claims from tables, comparison rows and prose", () => {
    const claims = performanceClaims(
      doc(["Analyte", "Clinical sensitivity", "Clinical specificity", "CT", "97.4%", "99.3%", "NG", "96.8%", "99.6%", "Limit of detection (CT)", "25 copies/mL", "40 copies/mL", "Limit of detection: CT 50 copies/mL; NG 60 copies/mL."].join("\n"))
    );
    expect(claims.map((c) => `${c.analyte} ${c.metric} ${c.value}`)).toEqual([
      "CT sensitivity 97.4",
      "CT specificity 99.3",
      "NG sensitivity 96.8",
      "NG specificity 99.6",
      "CT lod 25",
      "CT lod 50",
      "NG lod 60",
    ]);
  });
});

const variant = (patch: (spec: MockSpec) => MockSpec): MockSpec => patch(structuredClone(US_MOCK_SPEC));

describe("US checks on variants of the US mock", () => {
  it("US-07: an OTC device must not say Rx only, and Form 3881 must tick OTC", async () => {
    const spec = variant((s) => ({ ...s, scope: { ...s.scope, us: { ...s.scope.us, useType: "otc" } } }));
    const { engine } = await runSpecChecks(spec);
    const us07 = engine.findings.filter((f) => f.checkId === "US-07").map((f) => f.title);
    expect(us07).toEqual(expect.arrayContaining(['ND-US-201 says "Rx only" for an over-the-counter device', "ND-US-002 ticks prescription; the scope gives over-the-counter use"]));
  });

  it("US-09: a software device needs a documentation level and an SBOM", async () => {
    const spec = variant((s) => ({
      ...s,
      scope: { ...s.scope, flags: ["software"] },
      documents: [
        ...s.documents,
        {
          file: "v1/13_ND-US-601_Software_documentation_and_cybersecurity.docx",
          docNumber: "ND-US-601",
          title: "Software documentation and cybersecurity",
          revision: "1",
          issueDate: "2026-10-01",
          slots: ["us_software_cyber"],
          blocks: [{ heading: "1 Overview" }, { table: [["Item", "Value"], ["Documentation level", "Basic"]] }],
        },
      ],
    }));
    const { engine } = await runSpecChecks(spec);
    expect(engine.findings.filter((f) => f.checkId === "US-09").map((f) => f.title)).toEqual(["No software bill of materials (SBOM)"]);
  });

  it("US-checks do not run on an EU-only dossier", async () => {
    const spec = variant((s) => ({ ...s, scope: { ...s.scope, marketsEu: true, marketsUs: false } }));
    const { engine } = await runSpecChecks(spec);
    expect(engine.runs.some((r) => r.checkId.startsWith("US-"))).toBe(false);
  });
});
