export type ReviewBatchStatus = "pending" | "running" | "completed" | "failed";

export type ReviewBatchProgress = {
  batchId: string;
  status: ReviewBatchStatus;
  totalChecks: number;
  finishedChecks: number;
  completedCheckIds: string[];
  failedCheckIds: string[];
  skippedCheckIds: string[];
  error: string | null;
};

/**
 * Categorizes checks by execution speed for optimal workflow scheduling.
 * - "fast": Deterministic checks with no AI/LLM calls (string parsing only)
 * - "slow": Checks that require AI/LLM calls or external service calls
 */
export type CheckSpeedCategory = "fast" | "slow";

export function categorizeCheckSpeed(checkId: string): CheckSpeedCategory {
  // These checks are pure string parsing, no AI calls
  if (checkId === "citations.resolves") return "fast";
  if (checkId === "writing.cross_references") return "fast";
  if (checkId === "citations.external_refs") return "fast";
  // Generalized labelled-cells check (deterministic date/citation verification)
  if (checkId === "report.labelled_cells") return "fast";
  // ELR deterministic checks (date/prose validation, no LLM)
  if (checkId.startsWith("report.elr.")) return "fast";

  // All other checks involve LLM calls
  return "slow";
}

/**
 * Partitions check IDs into fast and slow categories.
 */
export function partitionChecksBySpeed(checkIds: string[]): {
  fast: string[];
  slow: string[];
} {
  const fast: string[] = [];
  const slow: string[] = [];
  for (const id of checkIds) {
    if (categorizeCheckSpeed(id) === "fast") {
      fast.push(id);
    } else {
      slow.push(id);
    }
  }
  return { fast, slow };
}
