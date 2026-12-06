import { createHash } from "node:crypto";
import type { FindingDraft } from "@/lib/dossier/engine/types";

/**
 * Stable finding identity across snapshots: check + field + subject + the
 * sorted set of logical documents involved, never the values. S1 → S2:
 * fingerprint gone = verified, present in both = still open, new = new.
 */
export function findingDocNumbers(finding: Pick<FindingDraft, "citations">): string[] {
  return [...new Set(finding.citations.map((c) => c.docNumber ?? c.filename))].sort();
}

/** Only the documents that deviate: a reference passage added or dropped later must not change identity. */
export function findingFingerprint(finding: FindingDraft): string {
  const deviating = [
    ...new Set(finding.citations.filter((c) => c.role === "deviation").map((c) => c.docNumber ?? c.filename)),
  ].sort();
  const parts = [finding.checkId, finding.fieldType, finding.subjectKey, ...deviating];
  return createHash("sha256").update(parts.join("␟")).digest("hex").slice(0, 32);
}
