/**
 * Imports the synthetic mock dossier answer key into JSON for `pnpm dossier-eval`.
 *
 *   pnpm exec tsx scripts/dossier/import-answer-key.ts [path/to.xlsx]
 *
 * Source: Drive sheet "Gap checker mock dossier – answer key (SYNTHETIC)",
 * exported to src/lib/dossier/__fixtures__/mock-dossier/answer-key.xlsx.
 */

import fs from "node:fs";
import path from "node:path";
import type {
  AnswerKey,
  AnswerKeyIssue,
  AnswerKeyNearMiss,
  AnswerKeyV2Expected,
} from "@/lib/dossier/eval/answer-key-types";
import { docNumbersIn, quotedValues } from "@/lib/dossier/eval/doc-refs";
import { readSheetRecords } from "./xlsx-rows";

const DIR = "src/lib/dossier/__fixtures__/mock-dossier";
const DEFAULT_SOURCE = `${DIR}/answer-key.xlsx`;
const OUTPUT = `${DIR}/answer-key.json`;

/** Short names the answer key uses for the 13 mock documents. */
const ABBREVIATIONS: Record<string, string> = {
  DoC: "ND-QA-901",
  "Device description": "ND-TD-101",
  DD: "ND-TD-101",
  SSP: "ND-SSP-801",
  Label: "ND-LB-202",
  "vial labels": "ND-LB-202",
  IFU: "ND-LB-201",
  PEP: "ND-PE-601",
  PER: "ND-PE-602",
  APR: "ND-AP-611",
  RMF: "ND-RM-501",
  GSPR: "ND-TD-401",
  index: "ND-TD-000",
  "PMS plan": "ND-PM-701",
  "PMPF plan": "ND-PM-702",
};

/**
 * Curated match hints. Issues with no quoted value (or a generic one like
 * 'Rev. C') would otherwise match any finding on the same documents, which
 * lets a neighbouring finding "re-report" an issue v2 closed.
 */
const ISSUE_OVERRIDES: Record<string, { wrongValues?: string[]; requiredDocNumbers?: string[] }> = {
  "MD-003": { wrongValues: ["0096"] },
  "MD-004": { wrongValues: ["NDX-CTNG-24"] },
  "MD-006": { wrongValues: ["Rule 3(b)"] },
  "MD-011": { wrongValues: ["rectal"] },
  "MD-012": { wrongValues: ["14 days"] },
  "MD-016": { wrongValues: ["spermicide", "nonoxynol"] },
  "MD-026": { wrongValues: ["15"] },
  "MD-029": { wrongValues: ["rev C"], requiredDocNumbers: ["ND-LB-201"] },
  "MD-031": { wrongValues: ["date of issue", "revision history"], requiredDocNumbers: ["ND-LB-201"] },
  // The key quotes "[To be completed …]": the ellipsis stands for elided text, not a literal character.
  "MD-038": { wrongValues: ["[To be completed"] },
  "MD-039": { wrongValues: ["5.2(c)", "appropriateness"] },
};

/** Read from the "v2 changes" tab (regression R-01 and its consequential C-14). */
const V2_EXPECTED: AnswerKeyV2Expected[] = [
  {
    id: "R-01",
    checkId: "C-11",
    severity: "high",
    docNumbers: ["ND-AP-611", "ND-LB-201", "ND-PE-602", "ND-SSP-801"],
    wrongValues: ["100 IFU/mL"],
    requiredDocNumbers: ["ND-LB-201"],
    description:
      "IFU rev E §12.1 CT LoD changed to '100 IFU/mL' while APR, PER and SSP v2 say 10 IFU/mL (regression introduced by v2).",
  },
  {
    id: "V2-C14",
    checkId: "C-14",
    severity: "medium",
    docNumbers: ["ND-LB-201", "ND-TD-401"],
    wrongValues: ["rev D"],
    requiredDocNumbers: ["ND-TD-401", "ND-LB-201"],
    description:
      "GSPR ND-TD-401 rev B rows 4, 11, 20.1 still cite ND-LB-201 rev D; after v2 the current IFU is rev E.",
  },
];

const severity = (value: string) =>
  value.toLowerCase() as AnswerKeyIssue["severity"];

async function main() {
  const source = process.argv[2] ?? DEFAULT_SOURCE;

  const issues: AnswerKeyIssue[] = (await readSheetRecords(source, "Issues"))
    .filter((r) => r["Issue ID"])
    .map((r) => {
      const locations = r["Documents & locations"];
      const closed = r["Closed in v2"];
      const override = ISSUE_OVERRIDES[r["Issue ID"]] ?? {};
      return {
        id: r["Issue ID"],
        checkId: r["Check ID"],
        catalogueRefs: r["Catalogue row / IVDR reference"]
          .split(/;\s*/)
          .map((s) => s.trim())
          .filter(Boolean),
        severity: severity(r["Severity"]),
        locations,
        docNumbers: docNumbersIn(locations, ABBREVIATIONS),
        wrong: r["What's wrong"],
        wrongValues: override.wrongValues ?? quotedValues(r["What's wrong"]),
        requiredDocNumbers: override.requiredDocNumbers ?? [],
        expectedFinding: r["Expected finding"],
        correctValue: r["Correct value / fix"],
        difficulty: r["Difficulty"].toLowerCase() as AnswerKeyIssue["difficulty"],
        closedInV2: /^yes/i.test(closed),
        closedNote: closed,
      };
    });

  const nearMisses: AnswerKeyNearMiss[] = (
    await readSheetRecords(source, "Near-miss controls")
  )
    .filter((r) => r["Control ID"])
    .map((r) => ({
      id: r["Control ID"],
      checkIds: r["Check ID"].split(/\s*\/\s*/).filter(Boolean),
      item: r["Item"],
      why: r["Why it is NOT an issue"],
      docNumbers: docNumbersIn(r["Item"], ABBREVIATIONS),
      tokens: [
        ...quotedValues(r["Item"]),
        ...(r["Item"].match(/\d+(?:\.\d+)?%/g) ?? []),
      ],
    }));

  const documents = (await readSheetRecords(source, "Documents"))
    .filter((r) => r["Doc ID"])
    .map((r) => ({
      docNumber: r["Doc ID"],
      title: r["Title"],
      v1File: r["v1 file"],
      v1Revision: r["v1 rev (in file)"],
      v2File: r["v2 file"] || null,
      v2Revision: r["v2 rev"] || null,
    }));

  const truthValues = Object.fromEntries(
    (await readSheetRecords(source, "Truth values"))
      .filter((r) => r["Item"])
      .map((r) => [r["Item"], r["Correct value"]])
  );

  const key: AnswerKey = {
    source: "Gap checker mock dossier – answer key (SYNTHETIC), Drive, 1 Dec 2026",
    documents,
    abbreviations: ABBREVIATIONS,
    issues,
    nearMisses,
    v2Expected: V2_EXPECTED,
    truthValues,
  };

  const missingDocs = issues.filter((issue) => issue.docNumbers.length === 0);
  if (missingDocs.length > 0) {
    throw new Error(`Issues without documents: ${missingDocs.map((i) => i.id).join(", ")}`);
  }

  fs.writeFileSync(path.resolve(OUTPUT), `${JSON.stringify(key, null, 2)}\n`);
  console.log(
    `Wrote ${OUTPUT}: ${issues.length} issues, ${nearMisses.length} near-miss controls, ${documents.length} documents`
  );
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
