import { checkCompleteness } from "@/lib/dossier/engine/checks/comp";
import { checkGsprPointers, gsprDocument, parseGsprRows } from "@/lib/dossier/engine/checks/c13-gspr";
import { checkRevisions } from "@/lib/dossier/engine/checks/c14-revisions";
import { checkSlots } from "@/lib/dossier/engine/checks/slots";
import type { CheckContext, CheckRunResult, FindingDraft } from "@/lib/dossier/engine/types";

/**
 * Rule-set version stamped on every snapshot. Bump when a check's logic
 * changes so findings from different rule sets are not compared blindly.
 */
export const DOSSIER_RULESET_VERSION = "dossier-rules-2026-12-04.1";

export type CheckRunner = {
  checkId: string;
  run: (ctx: CheckContext) => Promise<CheckRunResult> | CheckRunResult;
};

async function runC13(ctx: CheckContext): Promise<CheckRunResult> {
  const gspr = gsprDocument(ctx);
  if (!gspr) return { checkId: "C-13", findings: [], skipped: "No GSPR checklist in the dossier." };
  const rows = parseGsprRows(gspr);
  if (rows.length === 0) return { checkId: "C-13", findings: [], skipped: "The GSPR checklist table could not be read." };
  return { checkId: "C-13", findings: checkGsprPointers(ctx, rows, gspr), skipped: null };
}

export const CHECK_RUNNERS: CheckRunner[] = [
  { checkId: "SLOT", run: checkSlots },
  { checkId: "COMP", run: checkCompleteness },
  { checkId: "C-13", run: runC13 },
  { checkId: "C-14", run: checkRevisions },
];

export type EngineResult = {
  findings: FindingDraft[];
  runs: { checkId: string; findings: number; skipped: string | null; error: string | null }[];
};

/** Runs every check; one failing check never stops the others. */
export async function runDossierChecks(ctx: CheckContext, runners: CheckRunner[] = CHECK_RUNNERS): Promise<EngineResult> {
  const findings: FindingDraft[] = [];
  const runs: EngineResult["runs"] = [];
  for (const runner of runners) {
    try {
      const result = await runner.run(ctx);
      findings.push(...result.findings);
      runs.push({ checkId: runner.checkId, findings: result.findings.length, skipped: result.skipped, error: null });
    } catch (error) {
      runs.push({
        checkId: runner.checkId,
        findings: 0,
        skipped: null,
        error: error instanceof Error ? error.message : String(error),
      });
    }
  }
  return { findings, runs };
}
