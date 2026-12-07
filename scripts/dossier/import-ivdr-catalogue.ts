/**
 * Imports the IVDR Requirement Catalogue v1 workbook into versioned JSON.
 *
 *   pnpm exec tsx scripts/dossier/import-ivdr-catalogue.ts [path/to.xlsx]
 *
 * Source: Drive sheet "Andrei Health – IVDR Requirement Catalogue v1",
 * exported as XLSX to src/lib/dossier/catalogue/source/ivdr-catalogue-v1.xlsx.
 * Re-importing a new sheet version is a reviewed PR, never a runtime fetch.
 */

import fs from "node:fs";
import path from "node:path";
import type {
  CatalogueCheckType,
  CatalogueFile,
  CatalogueRow,
} from "@/lib/dossier/catalogue/catalogue-types";
import { readSheetRecords } from "./xlsx-rows";

const DEFAULT_SOURCE = "src/lib/dossier/catalogue/source/ivdr-catalogue-v1.xlsx";
const OUTPUT = "src/lib/dossier/catalogue/ivdr-catalogue-v1.json";
const CATALOGUE_VERSION = "ivdr-v1-2026-11-16";

const CHECK_TYPES: readonly CatalogueCheckType[] = [
  "Presence",
  "Content",
  "Consistency",
  "Freshness",
];

function splitList(value: string): string[] {
  return value
    .split(/;\s*/)
    .map((item) => item.trim())
    .filter(Boolean);
}

function checkTypes(value: string): CatalogueCheckType[] {
  const found = new Set<CatalogueCheckType>();
  for (const part of splitList(value)) {
    const type = CHECK_TYPES.find((t) => part.startsWith(t));
    if (type) found.add(type);
  }
  return [...found];
}

/** Module 2: admin slots with no catalogue row yet. */
const ANDREI_ADDITIONS: CatalogueRow[] = [
  {
    id: "LA-NB-CERT",
    layer: "Linked artefact / applicability hook",
    sourceRef: "Art. 51; Annex XII",
    link: "https://eur-lex.europa.eu/legal-content/EN/TXT/HTML/?uri=CELEX:02017R0746-20250110#anx_XII",
    requirement: "Notified body certificate(s) covering the device; number and expiry match the DoC.",
    expectedDocument: "NB certificate",
    evidenceType: "Certificate",
    applicability: "Class B, C, D",
    checkTypes: ["Presence", "Consistency"],
    crossDocLinks: ["LA-DoC"],
    mdrEquivalent: "MDR Art. 56; Annex XII",
    imdrf: "1.06",
    estar: "None",
    mappingStatus: "Andrei addition (Module 2)",
    standardsHook: "",
    notes: "Sits outside the TD; added so C-15 findings can link to a slot.",
    andreiAddition: true,
  },
  {
    id: "LA-NB-FINDINGS",
    layer: "Linked artefact / applicability hook",
    sourceRef: "Annex IX s.4",
    link: "https://eur-lex.europa.eu/legal-content/EN/TXT/HTML/?uri=CELEX:02017R0746-20250110#anx_IX",
    requirement: "Notified body findings / deficiency list and the manufacturer's responses.",
    expectedDocument: "NB findings / deficiency list",
    evidenceType: "NB letter; response",
    applicability: "Where applicable",
    checkTypes: ["Presence"],
    crossDocLinks: [],
    mdrEquivalent: "MDR Annex IX s.4",
    imdrf: "",
    estar: "None",
    mappingStatus: "Andrei addition (Module 2)",
    standardsHook: "",
    notes: "Ingestible so each NB finding links to slots and fixes.",
    andreiAddition: true,
  },
  {
    id: "LA-FDA-AI",
    layer: "Linked artefact / applicability hook",
    sourceRef: "FDA 510(k) / De Novo / PMA review",
    link: "https://www.fda.gov/medical-devices/premarket-notification-510k/510k-submission-process",
    requirement: "FDA additional information (AI) request letter and response.",
    expectedDocument: "FDA AI request letter / response",
    evidenceType: "FDA letter; response",
    applicability: "Where applicable",
    checkTypes: ["Presence"],
    crossDocLinks: [],
    mdrEquivalent: "",
    imdrf: "",
    estar: "Administrative Documentation",
    mappingStatus: "Andrei addition (Module 2)",
    standardsHook: "",
    notes: "US market only.",
    andreiAddition: true,
  },
];

async function main() {
  const source = process.argv[2] ?? DEFAULT_SOURCE;
  const records = await readSheetRecords(source, "IVDR_Catalogue");
  const rows: CatalogueRow[] = records
    .filter((r) => r["ID"])
    .map((r) => ({
      id: r["ID"],
      layer: r["Layer"],
      sourceRef: r["Source ref (IVDR)"],
      link: r["EUR-Lex link"],
      requirement: r["Requirement (paraphrase, key words quoted)"],
      expectedDocument: r["Dossier slot / expected document"],
      evidenceType: r["Evidence type"],
      applicability: r["Applicability conditions"],
      checkTypes: checkTypes(r["Check type"]),
      crossDocLinks: splitList(r["Cross-doc links (IDs)"]),
      mdrEquivalent: r["MDR equivalent"],
      imdrf: r["IMDRF IVD ToC mapping"],
      estar: r["eSTAR mapping"],
      mappingStatus: r["Mapping status"],
      standardsHook: r["Standards hook (candidate, hypothesis)"],
      notes: r["Notes"],
    }));

  const ids = new Set(rows.map((row) => row.id));
  if (ids.size !== rows.length) throw new Error("Duplicate catalogue IDs");
  for (const addition of ANDREI_ADDITIONS) {
    if (ids.has(addition.id)) throw new Error(`${addition.id} now exists in the sheet`);
  }

  const classApplicability = (await readSheetRecords(source, "Class_Applicability")).map(
    (r) => ({
      obligation: r["Obligation"],
      A: r["Class A"],
      B: r["Class B"],
      C: r["Class C"],
      D: r["Class D"],
      source: r["Source"],
    })
  );
  const tags = (await readSheetRecords(source, "Applicability_Tags")).map((r) => ({
    tag: r["Tag"],
    meaning: r["Meaning"],
    derivation: r["How the engine can derive it (hypothesis)"],
  }));

  const file: CatalogueFile = {
    version: CATALOGUE_VERSION,
    source: "Andrei Health – IVDR Requirement Catalogue v1 (Module 1 deliverable, built 16 Nov 2026)",
    status: "v1 DRAFT for review. Not legal advice. Not yet reviewed by an IVD RA expert.",
    rows: [...rows, ...ANDREI_ADDITIONS],
    classApplicability,
    tags,
  };

  fs.writeFileSync(path.resolve(OUTPUT), `${JSON.stringify(file, null, 2)}\n`);
  console.log(
    `Wrote ${OUTPUT}: ${rows.length} sheet rows + ${ANDREI_ADDITIONS.length} Andrei additions`
  );
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
