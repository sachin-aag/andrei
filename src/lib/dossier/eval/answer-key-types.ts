/** Shape of `__fixtures__/mock-dossier/answer-key.json` (scripts/dossier/import-answer-key.ts). */

export type AnswerKeyIssue = {
  id: string;
  checkId: string;
  catalogueRefs: string[];
  severity: "high" | "medium" | "low";
  locations: string;
  /** Logical documents named in the locations (doc numbers + resolved abbreviations). */
  docNumbers: string[];
  wrong: string;
  /** Quoted values from "What's wrong"; a hit must mention one when present. */
  wrongValues: string[];
  /** Documents every hit must cite (curated where doc overlap alone is ambiguous). */
  requiredDocNumbers: string[];
  expectedFinding: string;
  correctValue: string;
  difficulty: "easy" | "medium" | "hard";
  closedInV2: boolean;
  closedNote: string;
};

export type AnswerKeyNearMiss = {
  id: string;
  checkIds: string[];
  item: string;
  why: string;
  docNumbers: string[];
  tokens: string[];
};

/** Findings expected only after the v2 upload (regression + consequential). */
export type AnswerKeyV2Expected = {
  id: string;
  checkId: string;
  severity: "high" | "medium" | "low";
  docNumbers: string[];
  wrongValues: string[];
  requiredDocNumbers: string[];
  description: string;
};

export type AnswerKeyDocument = {
  docNumber: string;
  title: string;
  v1File: string;
  v1Revision: string;
  v2File: string | null;
  v2Revision: string | null;
};

export type AnswerKey = {
  source: string;
  documents: AnswerKeyDocument[];
  abbreviations: Record<string, string>;
  issues: AnswerKeyIssue[];
  nearMisses: AnswerKeyNearMiss[];
  v2Expected: AnswerKeyV2Expected[];
  truthValues: Record<string, string>;
};
