import { describe, expect, it } from "vitest";
import { docNumbersIn, quotedValues } from "@/lib/dossier/eval/doc-refs";
import { MOCK_DOSSIER_ANSWER_KEY as KEY } from "@/lib/dossier/eval/mock-dossier";
import {
  findingHitsTarget,
  goldFinding,
  normalizeEvalText,
  scoreFindings,
  scoreV2Scenario,
  type EvalFinding,
} from "@/lib/dossier/eval/score-findings";

const issue = (id: string) => KEY.issues.find((i) => i.id === id)!;

describe("answer key", () => {
  it("has the published counts", () => {
    expect(KEY.issues).toHaveLength(40);
    expect(KEY.issues.filter((i) => i.closedInV2)).toHaveLength(19);
    expect(KEY.nearMisses).toHaveLength(19);
    expect(KEY.documents).toHaveLength(13);
    const perCheck = Object.fromEntries(
      [...new Set(KEY.issues.map((i) => i.checkId))].map((c) => [
        c,
        KEY.issues.filter((i) => i.checkId === c).length,
      ])
    );
    expect(perCheck).toMatchObject({ "C-11": 4, "C-13": 4, "C-14": 4, "C-16": 2, COMP: 3, LBL: 1 });
  });

  it("resolves abbreviations to doc numbers", () => {
    expect(docNumbersIn("PEP ND-PE-601 rev 1 §1 vs DD §2.1(ii), IFU §1, PER §2", KEY.abbreviations)).toEqual([
      "ND-LB-201",
      "ND-PE-601",
      "ND-PE-602",
      "ND-TD-101",
    ]);
    expect(docNumbersIn("performance evaluation", KEY.abbreviations)).toEqual([]);
    expect(quotedValues("SSP CT LoD '5 IFU/mL'; APR 10.0")).toEqual(["5 IFU/mL"]);
  });
});

describe("scoreFindings", () => {
  it("scores an empty set as zero recall with no precision", () => {
    const score = scoreFindings(KEY, []);
    expect(score.overall).toMatchObject({ found: 0, planted: 40, precision: null, recall: 0 });
  });

  it("scores the gold set as perfect", () => {
    const score = scoreFindings(KEY, KEY.issues.map(goldFinding));
    expect(score.overall).toMatchObject({ found: 40, precision: 1, recall: 1 });
    expect(score.nearMissHits).toEqual([]);
  });

  it("keeps letter O and zero distinct (MD-002)", () => {
    expect(normalizeEvalText("TEST-BUDI-NDX-CTNG-O1")).not.toBe(normalizeEvalText("TEST-BUDI-NDX-CTNG-01"));
    const correctOnly: EvalFinding = {
      checkId: "C-01",
      docNumbers: ["ND-SSP-801", "ND-TD-101"],
      text: "Basic UDI-DI TEST-BUDI-NDX-CTNG-01 in both",
    };
    expect(findingHitsTarget(correctOnly, issue("MD-002"))).toBe(false);
    expect(
      findingHitsTarget({ ...correctOnly, text: "SSP says TEST-BUDI-NDX-CTNG-O1" }, issue("MD-002"))
    ).toBe(true);
  });

  it("needs the right check and enough of the right documents", () => {
    const hit: EvalFinding = {
      checkId: "C-11",
      docNumbers: ["ND-SSP-801", "ND-AP-611"],
      text: "SSP CT LoD 5 IFU/mL vs APR 10.0 IFU/mL",
    };
    expect(findingHitsTarget(hit, issue("MD-019"))).toBe(true);
    expect(findingHitsTarget({ ...hit, checkId: "C-12" }, issue("MD-019"))).toBe(false);
    expect(findingHitsTarget({ ...hit, docNumbers: ["ND-SSP-801"] }, issue("MD-019"))).toBe(false);
  });

  it("canonicalises formatting: dashes, minus, Rev. punctuation", () => {
    expect(normalizeEvalText("−25 °C – Rev. C")).toBe("-25 °c - rev c");
  });

  it("reports near-miss controls as false positives", () => {
    const fp: EvalFinding = {
      checkId: "C-11",
      docNumbers: ["ND-AP-611", "ND-LB-201"],
      text: "APR reports 10.0 IFU/mL but IFU reports 10 IFU/mL",
    };
    const score = scoreFindings(KEY, [fp]);
    expect(score.overall.precision).toBe(0);
    expect(score.nearMissHits.map((h) => h.controlId)).toContain("NM-04");
  });
});

describe("scoreV2Scenario", () => {
  const s2Gold = [
    ...KEY.issues.filter((i) => !i.closedInV2).map(goldFinding),
    ...KEY.v2Expected.map(goldFinding),
  ];

  it("passes the gold S2 set", () => {
    const score = scoreV2Scenario(KEY, s2Gold);
    expect(score.rows).toHaveLength(42);
    expect(score.pass).toBe(true);
  });

  it("fails when a closed issue is still reported (silent non-closure)", () => {
    const score = scoreV2Scenario(KEY, [...s2Gold, goldFinding(issue("MD-001"))]);
    expect(score.rows.find((r) => r.id === "MD-001")).toMatchObject({ expectation: "verified", ok: false });
  });

  it("fails when the R-01 regression is missed", () => {
    const score = scoreV2Scenario(KEY, s2Gold.filter((f) => !f.text.includes("100 IFU/mL")));
    expect(score.rows.find((r) => r.id === "R-01")?.ok).toBe(false);
  });
});
