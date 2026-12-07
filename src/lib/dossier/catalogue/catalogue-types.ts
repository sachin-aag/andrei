/** Shape of `ivdr-catalogue-v1.json` (written by `scripts/dossier/import-ivdr-catalogue.ts`). */

export type CatalogueCheckType =
  | "Presence"
  | "Content"
  | "Consistency"
  | "Freshness";

export type CatalogueRow = {
  id: string;
  layer: string;
  sourceRef: string;
  link: string;
  requirement: string;
  /** Free text from the sheet; mapped to slot keys by `slotsForCatalogueText`. */
  expectedDocument: string;
  evidenceType: string;
  /** Free text; evaluated by `evaluateRowApplicability`. */
  applicability: string;
  checkTypes: CatalogueCheckType[];
  crossDocLinks: string[];
  mdrEquivalent: string;
  imdrf: string;
  estar: string;
  mappingStatus: string;
  standardsHook: string;
  notes: string;
  /** Rows Andrei added on top of the sheet (Module 2 LA- rows). */
  andreiAddition?: boolean;
};

export type CatalogueClassObligation = {
  obligation: string;
  A: string;
  B: string;
  C: string;
  D: string;
  source: string;
};

export type CatalogueTag = {
  tag: string;
  meaning: string;
  derivation: string;
};

export type CatalogueFile = {
  version: string;
  source: string;
  status: string;
  rows: CatalogueRow[];
  classApplicability: CatalogueClassObligation[];
  tags: CatalogueTag[];
};
