import type { Market } from "@/lib/dossier/frameworks";
import type { VersionText } from "@/lib/dossier/docx-text";
import type { IndexRegisterEntry } from "@/lib/dossier/classify/index-register";
import type { DossierScope } from "@/lib/dossier/scope";

/**
 * Check engine (Module 6). Pure: documents + scope in, findings out. The
 * same code runs in the app (server/snapshot.ts), the eval harness and unit
 * tests; only the LLM runner differs (live, cached, or replayed).
 */

/** One current document revision as the checks see it. */
export type CheckDocument = {
  versionId: string;
  /** Controlled document number, e.g. ND-LB-201 (null when none was found). */
  docNumber: string | null;
  title: string | null;
  filename: string;
  revision: string | null;
  issueDate: string | null;
  /** Confirmed or auto-accepted slot keys (whole-file and section anchors). */
  slots: string[];
  text: VersionText;
};

export type SlotStateForChecks = {
  key: string;
  label: string;
  state: "present" | "queued" | "missing" | "missing_confirmed" | "not_applicable";
  reason: string | null;
};

export type Citation = {
  versionId: string;
  docNumber: string | null;
  filename: string;
  /** Section heading the quote sits under ("5 Storage and handling"), when known. */
  section: string | null;
  /** Verbatim text from the document. Never paraphrased. */
  quote: string;
  /** What this passage says for the compared field, normalised ("10 IFU/mL"). */
  value?: string;
  /** "deviation" = the passage that disagrees; "reference" = what it is compared with. */
  role: "deviation" | "reference" | "context";
  /**
   * The quote is the opening of the section the finding is about (e.g.
   * the section an item is missing from), not one statement of the value.
   */
  excerpt?: boolean;
};

export type FindingSeverity = "high" | "medium" | "low";

export type FindingKind =
  | "inconsistent"
  | "missing"
  | "na_without_reason"
  | "unsupported_claim"
  | "incomplete"
  | "outdated_reference";

export type FindingDraft = {
  checkId: string;
  severity: FindingSeverity;
  kind: FindingKind;
  method: "rule" | "llm";
  needsExpert: boolean;
  /** Field compared (fingerprint part), e.g. "basic_udi_di", "lod". */
  fieldType: string;
  /** What within the field (fingerprint part), e.g. "CT", "row:15", "ND-LB-202". */
  subjectKey: string;
  title: string;
  message: string;
  /** The value the documents should carry, when there is one. */
  referenceValue: string | null;
  citations: Citation[];
  /** Catalogue v1 row IDs the finding rests on. */
  catalogueRefs: string[];
  /**
   * Markets the finding applies to. Set by the check when it knows better
   * than its framework list (an EU-only element of a shared check); the
   * engine fills it from the check's frameworks otherwise.
   */
  markets?: Market[];
};

export type LlmFamilyRequest = {
  family: string;
  promptVersion: string;
  /** Cache key input: the passage the model reads (hashed with family + prompt version). */
  input: string;
  prompt: string;
};

/**
 * Runs a structured LLM call. Implementations cache by
 * hash(family, promptVersion, model, input) and return null when no model
 * is available (the check then reports that it could not run).
 */
export type LlmRunner = {
  modelId: string;
  run<T>(request: LlmFamilyRequest, schema: import("zod").ZodType<T>): Promise<T | null>;
};

export type CheckContext = {
  scope: DossierScope;
  documents: CheckDocument[];
  /** Index register (ND-TD-000) rows, when the dossier has an index. */
  register: { docNumber: string | null; entries: IndexRegisterEntry[] } | null;
  /** Every doc number known in the dossier (any revision), for "does this document exist". */
  knownDocNumbers: string[];
  slots: SlotStateForChecks[];
  llm: LlmRunner | null;
};

export type CheckRunResult = {
  checkId: string;
  findings: FindingDraft[];
  /** Set when the check could not run (e.g. no LLM available, no document for it). */
  skipped: string | null;
};
