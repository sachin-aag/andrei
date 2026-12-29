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

/**
 * Keys in metadata that are volatile (auto-generated timestamps, internal IDs)
 * and should NOT be included in the hash — changes to these do not invalidate
 * labelled-cell findings.
 */
const VOLATILE_METADATA_KEYS = new Set([
  "createdAt",
  "updatedAt",
  "lastModified",
  "lastSavedAt",
  "lastEvaluatedAt",
  "id",
  "reportId",
]);

/**
 * Extract all non-volatile string/primitive metadata fields for hashing.
 * Returns a stable object (sorted keys) so editing any cover/title-page
 * metadata field on any template invalidates the check hash.
 */
function extractAllMetadataFields(metadata: unknown): Record<string, string> {
  if (!metadata || typeof metadata !== "object") return {};
  const result: Record<string, string> = {};
  const record = metadata as Record<string, unknown>;
  
  // Sort keys for deterministic ordering
  const keys = Object.keys(record).sort();
  for (const key of keys) {
    if (VOLATILE_METADATA_KEYS.has(key)) continue;
    const value = record[key];
    // Only include primitive string/number/boolean values (not objects/arrays)
    if (typeof value === "string" && value.trim()) {
      result[key] = value.trim();
    } else if (typeof value === "number" && Number.isFinite(value)) {
      result[key] = String(value);
    } else if (typeof value === "boolean") {
      result[key] = String(value);
    }
  }
  return result;
}

/**
 * Extract identity fields from report metadata that should invalidate
 * the check hash when changed. Returns a stable object for hashing.
 *
 * For report-level checks (labelled_cells, elr.*), hash ALL non-volatile
 * metadata fields so editing any cover/title-page field on any template
 * marks affected checks as "Out of date".
 */
export function identityExtraForCheck(
  checkId: string,
  metadata: unknown
): Record<string, string> | undefined {
  // For report-level checks, include all metadata fields that affect validation
  if (checkId === "report.labelled_cells" || checkId.startsWith("report.elr.")) {
    return extractAllMetadataFields(metadata);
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
