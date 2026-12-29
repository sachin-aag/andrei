/**
 * Shared review content hash helpers. Used by run-checks.ts and snapshot.ts.
 */
import type { AllSectionsContent } from "@/lib/ai/evaluation-content-hash";
import { reviewContentHash } from "./content-hash";
import {
  REVIEW_CITATION_PROMPT_VERSION,
  REVIEW_ELR_PROMPT_VERSION,
  REVIEW_FDA_PROMPT_VERSION,
  REVIEW_LABELLED_CELLS_PROMPT_VERSION,
  REVIEW_WRITING_PROMPT_VERSION,
} from "./prompts";

/** Salt for a check category, used to invalidate cached runs when prompts change. */
export function saltForCheck(checkId: string): string {
  if (checkId.startsWith("fda.")) return REVIEW_FDA_PROMPT_VERSION;
  if (checkId.startsWith("citations.")) return REVIEW_CITATION_PROMPT_VERSION;
  if (checkId.startsWith("writing.")) return REVIEW_WRITING_PROMPT_VERSION;
  if (checkId === "report.labelled_cells") return REVIEW_LABELLED_CELLS_PROMPT_VERSION;
  // Legacy ELR-specific checks
  if (checkId.startsWith("report.elr.")) return REVIEW_ELR_PROMPT_VERSION;
  return "report-v3";
}

function metaString(metadata: unknown, key: string): string {
  if (!metadata || typeof metadata !== "object") return "";
  const value = (metadata as Record<string, unknown>)[key];
  return typeof value === "string" ? value.trim() : "";
}

/**
 * Extract identity fields from report metadata that should invalidate
 * the check hash when changed. Returns a stable object for hashing.
 */
export function identityExtraForCheck(
  checkId: string,
  metadata: unknown
): Record<string, string> | undefined {
  // For report-level checks, include key identity fields that affect validation
  if (checkId === "report.labelled_cells" || checkId.startsWith("report.elr.")) {
    return {
      nextPrqDate: metaString(metadata, "nextPrqDate"),
      lastPrqDate: metaString(metadata, "lastPrqDate"),
      lastPrqNo: metaString(metadata, "lastPrqNo"),
      periodTo: metaString(metadata, "periodTo"),
      periodFrom: metaString(metadata, "periodFrom"),
      documentNumber: metaString(metadata, "documentNumber"),
      equipmentId: metaString(metadata, "equipmentId"),
    };
  }
  return undefined;
}

/** Compute a content hash for a check, including identity metadata when relevant. */
export function hashForCheck(args: {
  sections: AllSectionsContent;
  checkId: string;
  metadata: unknown;
}): string {
  const extra = identityExtraForCheck(args.checkId, args.metadata);
  return reviewContentHash(args.sections, saltForCheck(args.checkId), extra);
}
