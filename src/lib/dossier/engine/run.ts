import {
  checkIndicationsForUse,
  checkPackageInsertElements,
  checkPerformanceClaims,
  checkPredicate,
  checkRxOtc,
  checkSoftwareDocumentation,
  checkUsClassification,
} from "@/lib/dossier/engine/checks/us";
import { checkGsprPointers, gsprDocument, parseGsprRows } from "@/lib/dossier/engine/checks/c13-gspr";
import { checkRevisions } from "@/lib/dossier/engine/checks/c14-revisions";
import { checkSlots } from "@/lib/dossier/engine/checks/slots";
import {
  checkBasicUdiDi,
  checkClassification,
  checkNotifiedBody,
  checkTradeName,
  checkUdiDis,
} from "@/lib/dossier/engine/checks/identity";
import { checkIntendedUser, checkLabelStorage } from "@/lib/dossier/engine/checks/users-storage";
import { checkAnalyticalClaims, checkIntendedPurpose, checkSpecimens } from "@/lib/dossier/engine/checks/claims";
import { checkElementChecklists, judgeNaJustifications } from "@/lib/dossier/engine/checks/judgements";
import {
  checkClinicalClaims,
  checkInterference,
  checkPmsChain,
  checkPopulation,
  checkRiskControls,
  checkTraceability,
} from "@/lib/dossier/engine/checks/release2";
import { checkPlaceholders } from "@/lib/dossier/engine/checks/comp";
import {
  checkCerCoverage,
  checkClaimsInCer,
  checkImplantCard,
  checkMaterials,
  checkMeasuringAccuracy,
  checkPmcf,
  checkShelfLife,
  checkSoftwareVersion,
  checkSscp,
  checkSterilisation,
} from "@/lib/dossier/engine/checks/mdr";
import type { CheckContext, CheckRunResult, FindingDraft, LlmRunner } from "@/lib/dossier/engine/types";
import { parseCatalogueRef } from "@/lib/dossier/catalogue";
import { getCheck } from "@/lib/dossier/catalogue/checks";
import { crosswalkHasRows, crosswalkRefs } from "@/lib/dossier/catalogue/crosswalk";
import { activeFrameworks, FRAMEWORK_MARKET, type Framework } from "@/lib/dossier/frameworks";

/**
 * Rule-set version stamped on every snapshot. Bump when a check's logic
 * changes so findings from different rule sets are not compared blindly.
 */
export const DOSSIER_RULESET_VERSION = "dossier-rules-2026-12-05.1";

export type CheckRunner = {
  checkId: string;
  run: (ctx: CheckContext) => Promise<CheckRunResult> | CheckRunResult;
};

async function runC13(ctx: CheckContext): Promise<CheckRunResult> {
  const gspr = gsprDocument(ctx);
  if (!gspr) return { checkId: "C-13", findings: [], skipped: "No GSPR checklist in the dossier." };
  const rows = parseGsprRows(gspr);
  if (rows.length === 0) return { checkId: "C-13", findings: [], skipped: "The GSPR checklist table could not be read." };
  const findings = [...checkGsprPointers(ctx, rows, gspr), ...(await judgeNaJustifications(ctx, rows, gspr))];
  return { checkId: "C-13", findings, skipped: null };
}

export const CHECK_RUNNERS: CheckRunner[] = [
  { checkId: "SLOT", run: checkSlots },
  { checkId: "C-01", run: checkBasicUdiDi },
  { checkId: "C-02", run: checkUdiDis },
  { checkId: "C-03", run: checkTradeName },
  { checkId: "C-04", run: checkClassification },
  { checkId: "C-05", run: checkIntendedPurpose },
  { checkId: "C-06", run: checkSpecimens },
  { checkId: "C-07", run: checkIntendedUser },
  { checkId: "C-08", run: checkPopulation },
  { checkId: "C-09", run: checkRiskControls },
  { checkId: "C-10", run: checkInterference },
  { checkId: "C-11", run: checkAnalyticalClaims },
  { checkId: "C-12", run: checkClinicalClaims },
  { checkId: "C-15", run: checkNotifiedBody },
  { checkId: "C-16", run: checkPmsChain },
  { checkId: "C-17", run: checkTraceability },
  { checkId: "LBL", run: checkLabelStorage },
  {
    checkId: "COMP",
    run: async (ctx) => ({ checkId: "COMP", findings: [...checkPlaceholders(ctx), ...(await checkElementChecklists(ctx))], skipped: null }),
  },
  { checkId: "C-13", run: runC13 },
  { checkId: "C-14", run: checkRevisions },
  // US (FDA), plan 2
  { checkId: "US-01", run: checkIndicationsForUse },
  { checkId: "US-02", run: checkPredicate },
  { checkId: "US-03", run: checkUsClassification },
  { checkId: "US-04", run: checkPackageInsertElements },
  { checkId: "US-06", run: checkPerformanceClaims },
  { checkId: "US-07", run: checkRxOtc },
  { checkId: "US-09", run: checkSoftwareDocumentation },
  // MDR (plan 2, P20–P21)
  { checkId: "M-01", run: checkClaimsInCer },
  { checkId: "M-02", run: checkCerCoverage },
  { checkId: "M-03", run: checkPmcf },
  { checkId: "M-04", run: checkSscp },
  { checkId: "M-05", run: checkMaterials },
  { checkId: "M-06", run: checkSterilisation },
  { checkId: "M-07", run: checkShelfLife },
  { checkId: "M-08", run: checkSoftwareVersion },
  { checkId: "M-09", run: checkImplantCard },
  { checkId: "M-10", run: checkMeasuringAccuracy },
];

export type EngineResult = {
  findings: FindingDraft[];
  runs: { checkId: string; findings: number; skipped: string | null; error: string | null }[];
};

/**
 * Wraps the model for one check: a call that throws or returns an answer
 * that does not parse counts as failed and reads as null, so the check's
 * rule-based part still reports. The failure is then recorded on the run
 * instead of looking like "nothing found".
 */
function trackedLlm(base: LlmRunner): { llm: LlmRunner; failure(): string | null } {
  let calls = 0;
  let failed = 0;
  let reason: string | null = null;
  return {
    llm: {
      modelId: base.modelId,
      async run(request, schema) {
        calls += 1;
        try {
          const answer = await base.run(request, schema);
          if (answer === null) {
            failed += 1;
            reason ??= "no usable answer";
          }
          return answer;
        } catch (error) {
          failed += 1;
          reason = error instanceof Error ? error.message : String(error);
          return null;
        }
      },
    },
    failure: () =>
      failed === 0
        ? null
        : `${failed} of ${calls} AI reads failed (${reason}). Findings that depend on them may be missing; run the checks again.`,
  };
}

/**
 * The finding as the dossier's frameworks see it: the markets it applies to,
 * and requirement refs in every active framework (its own, plus crosswalk
 * refs for a shared check). Refs of a framework the dossier is not checked
 * against are dropped.
 */
export function inFrameworks(finding: FindingDraft, checkFrameworks: readonly Framework[], active: readonly Framework[], product: "ivd" | "md" = "ivd"): FindingDraft {
  const ivdrRefs = finding.catalogueRefs.filter((ref) => parseCatalogueRef(ref).framework === "ivdr");
  // Only the target rows that fit the device type (809.10 for IVDs, 801 for other devices).
  const mappedInto = (f: Framework): string[] => (f === "ivdr" ? [] : crosswalkRefs(ivdrRefs, f, product));
  /**
   * A framework applies when one of its requirements backs the finding: an
   * own ref, or a crosswalk ref. A finding with no refs applies to every
   * framework of its check; so does one whose IVDR refs the crosswalk has
   * not reviewed yet (no row is not a "no equivalent").
   */
  const backedBy = (f: Framework) =>
    finding.catalogueRefs.length === 0 ||
    finding.catalogueRefs.some((ref) => parseCatalogueRef(ref).framework === f) ||
    (f !== "ivdr" && (mappedInto(f).length > 0 || (ivdrRefs.length > 0 && !crosswalkHasRows(ivdrRefs, f))));
  const applies = checkFrameworks.filter((f) => active.includes(f) && backedBy(f));
  const activeMarkets = new Set(active.map((f) => FRAMEWORK_MARKET[f]));
  const markets = (finding.markets ?? [...new Set(applies.map((f) => FRAMEWORK_MARKET[f]))]).filter((m) => activeMarkets.has(m));
  const inMarket = (f: Framework) => active.includes(f) && markets.includes(FRAMEWORK_MARKET[f]);
  const own = finding.catalogueRefs.filter((ref) => inMarket(parseCatalogueRef(ref).framework));
  const mapped = active.filter((f) => f !== "ivdr" && inMarket(f)).flatMap(mappedInto);
  return { ...finding, markets, catalogueRefs: [...new Set([...own, ...mapped])] };
}

/** Runs every check of the scope's frameworks; one failing check never stops the others. */
export async function runDossierChecks(ctx: CheckContext, runners: CheckRunner[] = CHECK_RUNNERS): Promise<EngineResult> {
  const findings: FindingDraft[] = [];
  const runs: EngineResult["runs"] = [];
  const active = activeFrameworks(ctx.scope);
  for (const runner of runners) {
    const check = getCheck(runner.checkId);
    const checkFrameworks = check?.frameworks ?? ["ivdr"];
    // Checks of a framework the dossier is not checked against, or of the other device type, are not part of its run.
    if (!checkFrameworks.some((f) => active.includes(f))) continue;
    if (check?.products && !check.products.includes(ctx.scope.product)) continue;
    const tracked = ctx.llm ? trackedLlm(ctx.llm) : null;
    try {
      const result = await runner.run(tracked ? { ...ctx, llm: tracked.llm } : ctx);
      // A finding no active framework backs (an EU-only artefact in a US-only dossier) is not reported.
      findings.push(...result.findings.map((f) => inFrameworks(f, checkFrameworks, active, ctx.scope.product)).filter((f) => f.markets!.length > 0));
      runs.push({
        checkId: runner.checkId,
        findings: result.findings.length,
        skipped: result.skipped,
        error: tracked?.failure() ?? null,
      });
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
