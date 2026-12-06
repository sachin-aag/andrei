/**
 * Dossier gap checker eval against the synthetic mock dossier.
 *
 *   pnpm dossier-eval                                  # self-check (empty + gold findings)
 *   pnpm dossier-eval -- --findings s1.json            # score S1 findings (EvalFinding[])
 *   pnpm dossier-eval -- --v2-findings s2.json         # v1 → v2 scenario
 *   pnpm dossier-eval -- --onboarding pred.json [--scenario v1|v1+v2]
 *   pnpm dossier-eval -- --live-onboarding [--scenario v1|v1+v2]   # run the pipeline on the fixtures
 *   add --json for machine-readable output
 *
 * Findings files hold `EvalFinding[]` ({ checkId, docNumbers, text }).
 * Onboarding files hold `OnboardingPrediction[]`. Later checkpoints add a
 * live mode that runs the pipeline on the fixtures; this file stays the
 * single scorer so numbers are comparable across runs.
 */

import fs from "node:fs";
import { RELEASE_1_CHECK_IDS } from "@/lib/dossier/catalogue/checks";
import { requiredSlots } from "@/lib/dossier/catalogue/slots";
import type { IvdrClass } from "@/lib/dossier/catalogue/scope-flags";
import {
  MOCK_DOSSIER_ANSWER_KEY as KEY,
  MOCK_DOSSIER_SLOT_LABELS as LABELS,
} from "@/lib/dossier/eval/mock-dossier";
import {
  goldFinding,
  scoreFindings,
  scoreV2Scenario,
  type EvalFinding,
  type FindingsScore,
} from "@/lib/dossier/eval/score-findings";
import { runLiveOnboarding } from "@/lib/dossier/eval/live-onboarding";
import { runLiveChecks, toEvalFinding, UNSCORED_CHECK_IDS } from "@/lib/dossier/eval/live-checks";
import { recordingLlmRunner, replayLlmRunner } from "@/lib/dossier/eval/llm-replay";
import { draftFixtureFix, evalPatchFindings, verifyFixtureFix } from "@/lib/dossier/eval/patches";
import {
  labelsForScenario,
  ONBOARDING_TARGETS,
  scoreOnboarding,
  type OnboardingPrediction,
  type OnboardingScenario,
} from "@/lib/dossier/eval/score-onboarding";

type Args = {
  liveOnboarding: boolean;
  liveChecks: boolean;
  record: boolean;
  dumpFindings?: string;
  findings?: string;
  v2Findings?: string;
  onboarding?: string;
  scenario: OnboardingScenario;
  json: boolean;
};

function parseArgs(argv: string[]): Args {
  const args: Args = { scenario: "v1", json: false, liveOnboarding: false, liveChecks: false, record: false };
  for (let i = 0; i < argv.length; i += 1) {
    const flag = argv[i];
    const next = () => {
      const value = argv[++i];
      if (!value) throw new Error(`${flag} needs a value`);
      return value;
    };
    if (flag === "--findings") args.findings = next();
    else if (flag === "--v2-findings") args.v2Findings = next();
    else if (flag === "--onboarding") args.onboarding = next();
    else if (flag === "--scenario") args.scenario = next() as OnboardingScenario;
    else if (flag === "--json") args.json = true;
    else if (flag === "--live-onboarding") args.liveOnboarding = true;
    else if (flag === "--live-checks") args.liveChecks = true;
    else if (flag === "--record") args.record = true;
    else if (flag === "--dump-findings") args.dumpFindings = next();
    else if (flag === "--") continue;
    else throw new Error(`Unknown flag ${flag}`);
  }
  return args;
}

const readJson = <T>(file: string): T => JSON.parse(fs.readFileSync(file, "utf8")) as T;
const pct = (value: number | null) => (value == null ? "  —  " : `${(value * 100).toFixed(1).padStart(5)}%`);

const TARGETS = { rule: { p: 0.95, r: 0.95 }, llm: { p: 0.85, r: 0.8 } };

function printFindings(title: string, score: FindingsScore) {
  console.log(`\n${title}`);
  console.log("check  planted found findings  precision  recall   R1");
  for (const row of score.perCheck) {
    const r1 = RELEASE_1_CHECK_IDS.includes(row.checkId) ? "yes" : "";
    console.log(
      `${row.checkId.padEnd(6)} ${String(row.planted).padStart(7)} ${String(row.found).padStart(5)} ${String(row.findings).padStart(8)}  ${pct(row.precision)}   ${pct(row.recall)}  ${r1}`
    );
  }
  const r1Issues = KEY.issues.filter((i) => RELEASE_1_CHECK_IDS.includes(i.checkId));
  const r1Found = r1Issues.filter((i) => score.foundIssueIds.includes(i.id)).length;
  console.log(
    `overall: recall ${pct(score.overall.recall)} (${score.overall.found}/${score.overall.planted}), precision ${pct(score.overall.precision)}, R1 recall ${r1Found}/${r1Issues.length}`
  );
  console.log(
    `by difficulty: ${Object.entries(score.byDifficulty).map(([d, v]) => `${d} ${v.found}/${v.planted}`).join(", ")}`
  );
  if (score.nearMissHits.length > 0) {
    console.log(`near-miss false positives: ${score.nearMissHits.map((h) => h.controlId).join(", ")}`);
  }
  if (score.missedIssueIds.length > 0 && score.missedIssueIds.length < KEY.issues.length) {
    console.log(`missed: ${score.missedIssueIds.join(", ")}`);
  }
  console.log(
    `targets (Module 6): rule checks P≥${TARGETS.rule.p} R≥${TARGETS.rule.r}; LLM-assisted P≥${TARGETS.llm.p} R≥${TARGETS.llm.r}`
  );
}

function selfCheck(json: boolean) {
  const empty = scoreFindings(KEY, []);
  const gold = scoreFindings(KEY, KEY.issues.map(goldFinding));
  const s2Gold: EvalFinding[] = [
    ...KEY.issues.filter((i) => !i.closedInV2).map(goldFinding),
    ...KEY.v2Expected.map(goldFinding),
  ];
  const v2 = scoreV2Scenario(KEY, s2Gold);
  const ok = empty.overall.recall === 0 && gold.overall.recall === 1 && gold.overall.precision === 1 && v2.pass;
  if (json) {
    console.log(JSON.stringify({ ok, empty: empty.overall, gold: gold.overall, v2Pass: v2.pass }, null, 2));
  } else {
    console.log(
      `Answer key: ${KEY.issues.length} planted issues, ${KEY.nearMisses.length} near-miss controls, ${KEY.issues.filter((i) => i.closedInV2).length} closed by v2, ${KEY.v2Expected.length} new in v2`
    );
    printFindings("Self-check: empty finding set", empty);
    printFindings("Self-check: gold finding set", gold);
    console.log(`\nSelf-check: gold v2 scenario ${v2.pass ? "PASS" : "FAIL"} (${v2.rows.length} expectations)`);
    console.log(ok ? "\nself-check OK" : "\nself-check FAILED");
  }
  if (!ok) process.exitCode = 1;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.liveChecks) {
    await liveChecks(args);
    return;
  }
  if (!args.findings && !args.v2Findings && !args.onboarding && !args.liveOnboarding) {
    selfCheck(args.json);
    return;
  }

  const output: Record<string, unknown> = {};
  if (args.findings) {
    const score = scoreFindings(KEY, readJson<EvalFinding[]>(args.findings));
    output.findings = score;
    if (!args.json) printFindings(`S1 findings: ${args.findings}`, score);
  }
  if (args.v2Findings) {
    const v2 = scoreV2Scenario(KEY, readJson<EvalFinding[]>(args.v2Findings));
    output.v2 = v2;
    if (!args.json) {
      const failed = v2.rows.filter((row) => !row.ok);
      console.log(`\nv2 scenario: ${v2.pass ? "PASS" : "FAIL"} (${v2.rows.length - failed.length}/${v2.rows.length})`);
      for (const row of failed) console.log(`  ✗ ${row.id} expected ${row.expectation}`);
    }
  }
  if (args.onboarding || args.liveOnboarding) {
    const scope = { deviceClass: LABELS.scope.deviceClass as IvdrClass, flags: [] };
    const required = requiredSlots(scope).map((slot) => slot.key);
    let predictions: OnboardingPrediction[];
    if (args.liveOnboarding) {
      const live = await runLiveOnboarding(args.scenario);
      predictions = live.predictions;
      output.queueConflicts = live.result.conflicts;
      if (!args.json) {
        console.log(`\nLive onboarding pipeline (${args.scenario})`);
        for (const p of predictions) {
          console.log(
            `  ${p.autoAccepted ? "auto " : "queue"} ${p.current ? "cur" : "old"} ${(p.docNumber ?? "—").padEnd(10)} rev ${(p.revision ?? "—").padEnd(4)} ${(p.issueDate ?? "—").padEnd(10)} ${p.file.padEnd(62)} ${p.slots.join(", ")}`
          );
        }
        console.log(`  queue conflicts: ${live.result.conflicts.map((c) => `${c.kind} ${c.docNumber ?? ""}: ${c.detail}`).join("\n                   ") || "none"}`);
      }
    } else {
      predictions = readJson<OnboardingPrediction[]>(args.onboarding!);
    }
    const score = scoreOnboarding(LABELS, predictions, args.scenario, required);
    output.onboarding = score;
    if (!args.json) {
      const t = ONBOARDING_TARGETS;
      console.log(`\nOnboarding (${args.scenario}, ${labelsForScenario(LABELS, args.scenario).length} files)`);
      console.log(`  auto-accept precision ${pct(score.autoAcceptPrecision)}  target ≥ ${pct(t.autoAcceptPrecision)}`);
      console.log(`  auto-accept rate      ${pct(score.autoAcceptRate)}  target ≥ ${pct(t.autoAcceptRate)}`);
      console.log(`  slot macro-F1         ${pct(score.slotMacroF1)}  target ≥ ${pct(t.slotMacroF1)}`);
      console.log(`  false-missing rate    ${pct(score.falseMissingRate)}  target ≤ ${pct(t.falseMissingRate)}`);
      console.log(`  false-present rate    ${pct(score.falsePresentRate)}  target ≤ ${pct(t.falsePresentRate)}`);
      console.log(`  doc number / revision / date  ${pct(score.metadata.docNumber)} / ${pct(score.metadata.revision)} / ${pct(score.metadata.issueDate)}`);
      console.log(`  current-revision accuracy ${pct(score.currentRevisionAccuracy)}  target ≥ ${pct(t.currentRevisionAccuracy)}`);
      if (score.missingPredictions.length) console.log(`  no prediction for: ${score.missingPredictions.join(", ")}`);
    }
  }
  if (args.json) console.log(JSON.stringify(output, null, 2));
}

/**
 * Runs the check engine on the fixtures. v1 → S1 scored against the 40
 * planted issues; v1+v2 → S2 scored as the v2 scenario. LLM calls replay
 * the committed recording; --record calls Gemini and refreshes it.
 */
async function liveChecks(args: Args) {
  const llm = args.record ? await recordingLlmRunner() : replayLlmRunner();
  const scenarios: OnboardingScenario[] = args.scenario === "v1+v2" ? ["v1+v2"] : ["v1", "v1+v2"];
  const output: Record<string, unknown> = {};
  for (const scenario of scenarios) {
    const { engine, documents } = await runLiveChecks(scenario, llm);
    if (scenario === "v1") {
      // Tracked-change fix drafts (P9) for a few findings, replayed by tests and E2E.
      for (const finding of evalPatchFindings(engine.findings)) {
        const drafted = await draftFixtureFix(finding, documents, llm);
        if (!args.json && drafted) {
          console.log(`Patch ${finding.checkId} ${finding.subjectKey}: ${drafted.plan.method}, ${drafted.plan.edits.length} edits${drafted.plan.refused ? ` (refused: ${drafted.plan.refused})` : ""}${drafted.plan.dropped.length ? `, ${drafted.plan.dropped.length} dropped` : ""}`);
          for (const edit of drafted.plan.edits) console.log(`  [${edit.paragraph}] ${edit.kind === "delete_row" ? `delete row "${edit.before}"` : `"${edit.find}" → "${edit.replace}"`}`);
          for (const d of drafted.plan.dropped) console.log(`  dropped: ${d.reason}: ${d.text}`);
        }
      }
      const gate = await verifyFixtureFix(llm);
      if (!args.json) {
        console.log(`Patch gate (MD-011 → re-read IFU → checks): ${gate.verified ? "verified" : "NOT verified"}; closed ${gate.closed.length} (${gate.closed.map((f) => `${f.checkId} ${f.subjectKey}`).join(", ")}); new ${gate.added.length}`);
        for (const f of gate.added) console.log(`  new: ${f.checkId} ${f.title}`);
        printRuns(gate.after.engine.runs);
      }
    }
    const scored = engine.findings.filter((f) => !UNSCORED_CHECK_IDS.has(f.checkId));
    const evalFindings = scored.map(toEvalFinding);
    if (args.dumpFindings) {
      fs.writeFileSync(
        args.dumpFindings.replace(/(\.json)?$/, `.${scenario.replace("+", "-")}.json`),
        JSON.stringify(engine.findings, null, 2)
      );
    }
    const unscored = engine.findings.length - scored.length;
    if (scenario === "v1") {
      const score = scoreFindings(KEY, evalFindings);
      output.s1 = { score, runs: engine.runs };
      if (!args.json) {
        printFindings(`S1 (v1) — live engine, ${engine.findings.length} findings (${unscored} dossier-level SLOT findings not scored)`, score);
        printRuns(engine.runs);
        for (const index of score.falsePositiveIndexes) {
          const f = scored[index]!;
          console.log(`  FP ${f.checkId} ${f.title}`);
        }
      }
    } else {
      const v2 = scoreV2Scenario(KEY, evalFindings);
      output.s2 = { v2, runs: engine.runs };
      if (!args.json) {
        const failed = v2.rows.filter((row) => !row.ok);
        console.log(`\nS2 (v1+v2) — v2 scenario: ${v2.pass ? "PASS" : "FAIL"} (${v2.rows.length - failed.length}/${v2.rows.length})`);
        for (const row of failed) console.log(`  ✗ ${row.id} expected ${row.expectation}`);
        printRuns(engine.runs);
      }
    }
  }
  if (args.record) await llm.flush?.();
  if (args.json) console.log(JSON.stringify(output, null, 2));
}

function printRuns(runs: { checkId: string; findings: number; skipped: string | null; error: string | null }[]) {
  const notes = runs.filter((run) => run.skipped || run.error);
  for (const run of notes) console.log(`  ${run.checkId}: ${run.error ? `ERROR ${run.error}` : `skipped – ${run.skipped}`}`);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
