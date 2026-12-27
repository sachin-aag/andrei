/**
 * ELR dataset + judge CLI.
 *
 *   pnpm elr-eval -- --dry-run
 *   pnpm elr-eval -- --setup --sync-gold
 *   pnpm elr-eval -- --judge --calibrate
 *   pnpm elr-eval -- --backfill
 *   pnpm elr-eval -- --backfill --write
 *
 * Default is dry-run. Live capture in the app is always on (no env kill
 * switch). `--backfill --write` copies historical customer drafts into
 * tenant-scoped Langfuse datasets — operator choice. `--experiment` uploads
 * judge scores only when ELR_JUDGE_UPLOAD=true.
 *
 * Judge: Gemini 4 Neon (`ELR_JUDGE_MODEL_SPEC`). Coding agent: Grok 4.6
 * (`ELR_CODING_MODEL_SPEC`) — not called from this script.
 */

import { config } from "dotenv";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { Evaluator } from "@langfuse/client";
import { isLangfuseEnabled } from "@/lib/observability/langfuse";
import {
  ELR_DATE_SELECTION_DATASET,
  ELR_GOLD_TENANT,
  ELR_SLICE_NAMES,
  elrDatasetNameForTenant,
  elrGoldDatasetName,
  elrSliceDatasetNamesForTenant,
  elrTenantSlug,
  type ElrEvalItemInput,
  type ElrExtractedDraft,
  type ElrSliceName,
} from "@/lib/eval/elr/types";
import {
  databaseHostFromUrl,
  looksLikeNeonHost,
  parseElrEvalArgs,
} from "@/lib/eval/elr/cli";
import { ELR_GOLD_CASES, type ElrGoldCase } from "@/lib/eval/elr/gold";
import {
  calibrateAgainstLabels,
  evaluateElrItem,
  formatCalibration,
} from "@/lib/eval/elr/experiment";
import {
  elrJudgeCredentialsAvailable,
  missingElrJudgeCredentialsMessage,
} from "@/lib/eval/elr/judge";
import { isElrJudgeUploadEnabled } from "@/lib/eval/elr/env";
import { ELR_JUDGE_MODEL_SPEC } from "@/lib/eval/model-resolver";

config({ path: ".env" });
config({ path: ".env.local", override: true });

const here = path.dirname(fileURLToPath(import.meta.url));
const LOCAL_LABELS = path.join(here, "elr-labels.local.json");

function currentTenantSlug(): string {
  return elrTenantSlug(
    process.env.ANDREI_CUSTOMER?.trim() ||
      process.env.NEXT_PUBLIC_ANDREI_CUSTOMER?.trim()
  );
}

function tenantsForCli(): string[] {
  return [...new Set([ELR_GOLD_TENANT, currentTenantSlug()])];
}

function printTarget(): void {
  const host = databaseHostFromUrl(process.env.DATABASE_URL);
  const customer =
    process.env.ANDREI_CUSTOMER?.trim() ||
    process.env.NEXT_PUBLIC_ANDREI_CUSTOMER?.trim() ||
    "(unset)";
  console.log(`database host: ${host}`);
  console.log(`ANDREI_CUSTOMER: ${customer}`);
  console.log(
    `Langfuse datasets: ${tenantsForCli()
      .flatMap((tenant) => elrSliceDatasetNamesForTenant(tenant))
      .join(", ")}`
  );
  if (looksLikeNeonHost(host)) {
    console.log(
      "warning: DATABASE_URL host looks like Neon. Backfill --write will copy from that database; default stays dry-run."
    );
  }
}

function goldToDraft(entry: ElrGoldCase): ElrExtractedDraft {
  return {
    suggestionId: entry.id,
    section: entry.input.section,
    targetField: entry.input.targetField,
    kind: entry.input.targetField === "table" ? "table" : "narrative",
    text: entry.modelOutput,
  };
}

function loadLocalLabels(): ElrGoldCase[] {
  if (!fs.existsSync(LOCAL_LABELS)) return [];
  const parsed = JSON.parse(fs.readFileSync(LOCAL_LABELS, "utf8")) as unknown;
  if (!Array.isArray(parsed)) {
    throw new Error("elr-labels.local.json must be an array");
  }
  console.log(`merged elr-labels.local.json (${parsed.length} overlay case(s))`);
  return parsed as ElrGoldCase[];
}

function allCases(): ElrGoldCase[] {
  const local = loadLocalLabels();
  const byId = new Map<string, ElrGoldCase>();
  for (const entry of ELR_GOLD_CASES) byId.set(entry.id, entry);
  for (const entry of local) byId.set(entry.id, entry);
  return [...byId.values()];
}

async function langfuseClient() {
  const { LangfuseClient } = await import("@langfuse/client");
  return new LangfuseClient();
}

function datasetDescription(slice: ElrSliceName, tenant: string): string {
  const kind =
    slice === ELR_DATE_SELECTION_DATASET
      ? "ELR date-bearing drafts"
      : "ELR narrative drafts";
  return `${kind} for tenant ${tenant} only — do not mix packs. Seeds until human_verified.`;
}

async function ensureDatasets(): Promise<void> {
  const client = await langfuseClient();
  for (const tenant of tenantsForCli()) {
    for (const slice of ELR_SLICE_NAMES) {
      const name = elrDatasetNameForTenant(slice, tenant);
      try {
        await client.api.datasets.create({
          name,
          description: datasetDescription(slice, tenant),
        });
        console.log(`created Langfuse dataset ${name}`);
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        if (!/already exists|409|conflict/i.test(message)) throw err;
        console.log(`Langfuse dataset ${name} already exists`);
      }
    }
  }
  await client.flush();
  await client.shutdown();
}

async function syncGold(cases: ElrGoldCase[]): Promise<void> {
  const client = await langfuseClient();
  for (const entry of cases) {
    const input: ElrEvalItemInput = {
      userRequest: entry.input.userRequest,
      section: entry.input.section,
      targetField: entry.input.targetField,
      citedPageEvidence: entry.input.citedPageEvidence,
      titlePageDates: entry.input.titlePageDates,
    };
    await client.dataset.createItem({
      datasetName: elrGoldDatasetName(entry.dataset),
      id: entry.id,
      input,
      expectedOutput: entry.expected,
      metadata: {
        modelOutput: entry.modelOutput,
        tenant: ELR_GOLD_TENANT,
        slice: entry.dataset,
        captureReason: "gold",
        reviewStatus: entry.reviewStatus,
        labelledBy: entry.labelledBy,
        notes: entry.notes,
        suggestionId: entry.id,
      },
    });
  }
  await client.flush();
  await client.shutdown();
  console.log(`synced ${cases.length} gold item(s)`);
}

async function listDatasets(): Promise<void> {
  const client = await langfuseClient();
  const names = tenantsForCli().flatMap((tenant) =>
    elrSliceDatasetNamesForTenant(tenant)
  );
  for (const name of names) {
    try {
      const dataset = await client.dataset.get(name);
      const count = Array.isArray(dataset.items) ? dataset.items.length : 0;
      console.log(`Langfuse dataset ${name}: ${count} item(s)`);
      if (Array.isArray(dataset.items)) {
        for (const item of dataset.items) {
          console.log(`  ${item.id}`);
        }
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      console.log(`Langfuse dataset ${name}: ${message}`);
    }
  }
  await client.shutdown();
}

type GoldEvalRow = {
  scores: Awaited<ReturnType<typeof evaluateElrItem>>["scores"];
  labels?: ElrGoldCase["expected"]["labels"];
};

async function evaluateGoldCases(cases: ElrGoldCase[]): Promise<GoldEvalRow[]> {
  const runJudge = elrJudgeCredentialsAvailable();
  if (!runJudge) {
    console.log(missingElrJudgeCredentialsMessage());
  } else {
    console.log(
      `judge model ${ELR_JUDGE_MODEL_SPEC.provider}/${ELR_JUDGE_MODEL_SPEC.modelId}`
    );
  }
  const results: GoldEvalRow[] = [];
  for (const entry of cases) {
    const evaluated = await evaluateElrItem({
      id: entry.id,
      draft: goldToDraft(entry),
      draftText: entry.modelOutput,
      itemInput: {
        userRequest: entry.input.userRequest,
        section: entry.input.section,
        targetField: entry.input.targetField,
        citedPageEvidence: entry.input.citedPageEvidence,
        titlePageDates: entry.input.titlePageDates,
      },
      expected: entry.expected,
      runJudge,
    });
    results.push({
      scores: evaluated.scores,
      labels: entry.expected.labels,
    });
    const bits = evaluated.scores
      .map((score) => `${score.criterion}=${score.verdict}/${score.source}`)
      .join(" ");
    console.log(`  ${evaluated.id}  ${bits}`);
    if (evaluated.judgeError) {
      console.log(`    ${evaluated.judgeError}`);
    }
  }
  if (!runJudge) {
    console.log("judge was not calibrated — credentials missing, code checks only.");
  }
  return results;
}

function printCalibration(rows: GoldEvalRow[], judgeRan: boolean): void {
  console.log(formatCalibration(calibrateAgainstLabels(rows)));
  if (!judgeRan) {
    console.log(
      "calibration used code checks only. Do not treat judge TPR/TNR as measured."
    );
  }
}

const criterionEvaluator: Evaluator = async ({ output }) => {
  const scores = (output as { scores?: Array<{ criterion: string; verdict: string }> })
    .scores;
  if (!Array.isArray(scores)) return [];
  return scores.map((score) => ({
    name: score.criterion,
    value: score.verdict === "pass" ? 1 : score.verdict === "fail" ? 0 : -1,
    comment: score.verdict,
    dataType: "NUMERIC" as const,
  }));
};

async function runExperiment(cases: ElrGoldCase[]): Promise<void> {
  if (!isElrJudgeUploadEnabled()) {
    console.log(
      "Refusing to upload judge scores. Set ELR_JUDGE_UPLOAD=true if you intend to write scores to the live Langfuse project."
    );
    return;
  }
  const { LangfuseClient } = await import("@langfuse/client");
  const { LangfuseSpanProcessor } = await import("@langfuse/otel");
  const { NodeTracerProvider } = await import("@opentelemetry/sdk-trace-node");
  const processor = new LangfuseSpanProcessor({
    baseUrl:
      process.env.LANGFUSE_BASE_URL?.trim() ||
      process.env.LANGFUSE_HOST?.trim() ||
      undefined,
    exportMode: "immediate",
    additionalHeaders: { "x-langfuse-ingestion-version": "4" },
  });
  const tracerProvider = new NodeTracerProvider({ spanProcessors: [processor] });
  tracerProvider.register();
  const client = new LangfuseClient();
  const runName = `elr-eval-${new Date().toISOString().slice(0, 19)}`;
  try {
    for (const slice of ELR_SLICE_NAMES) {
      const datasetName = elrGoldDatasetName(slice);
      const dataset = await client.dataset.get(datasetName);
      await dataset.runExperiment({
        name: datasetName,
        runName: `${runName}-${datasetName}`,
        description: `ELR ${datasetName} gold + code checks + Neon judge`,
        maxConcurrency: 2,
        task: async (item) => {
          const suggestionId = (item.metadata as { suggestionId?: unknown } | undefined)
            ?.suggestionId;
          const id = typeof suggestionId === "string" ? suggestionId : "";
          const entry = cases.find((row) => row.id === id);
          if (!entry) return { scores: [] };
          return evaluateElrItem({
            id: entry.id,
            draft: goldToDraft(entry),
            draftText: entry.modelOutput,
            itemInput: {
              userRequest: entry.input.userRequest,
              section: entry.input.section,
              targetField: entry.input.targetField,
              citedPageEvidence: entry.input.citedPageEvidence,
              titlePageDates: entry.input.titlePageDates,
            },
            expected: entry.expected,
            runJudge: elrJudgeCredentialsAvailable(),
          });
        },
        evaluators: [criterionEvaluator],
      });
      console.log(`Langfuse experiment run ${runName}-${datasetName}`);
    }
  } finally {
    await client.flush();
    await client.shutdown();
    await tracerProvider.shutdown();
  }
}

async function runBackfill(write: boolean): Promise<void> {
  printTarget();
  if (!process.env.DATABASE_URL) {
    console.log("backfill skipped: DATABASE_URL is unset.");
    return;
  }
  const { db } = await import("@/db");
  const { comments, reports } = await import("@/db/schema");
  const { eq, inArray } = await import("drizzle-orm");
  const { draftTextFromCommentContent } = await import("@/lib/eval/elr/drafts");
  const { isNonUserDismissal, planOutcomeCapture } = await import(
    "@/lib/eval/elr/capture"
  );
  const { upsertElrDatasetItem } = await import("@/lib/eval/elr/capture");

  const elrReports = await db
    .select({
      id: reports.id,
      documentNo: reports.documentNo,
      metadata: reports.metadata,
    })
    .from(reports)
    .where(eq(reports.documentType, "equipment_lifecycle_report"));
  const reportById = new Map(elrReports.map((row) => [row.id, row]));
  if (elrReports.length === 0) {
    console.log("backfill: 0 ELR reports on this database.");
    return;
  }

  const rows = await db
    .select({
      id: comments.id,
      reportId: comments.reportId,
      section: comments.section,
      contentPath: comments.contentPath,
      content: comments.content,
      status: comments.status,
      kind: comments.kind,
    })
    .from(comments)
    .where(inArray(comments.kind, ["ai_fix", "ai_redraft", "ai_grammar"]));

  let wouldWrite = 0;
  let skippedNonUser = 0;
  let skippedOpen = 0;
  let empty = 0;
  for (const row of rows) {
    const report = reportById.get(row.reportId);
    if (!report) continue;
    if (row.status !== "resolved" && row.status !== "dismissed") {
      skippedOpen += 1;
      continue;
    }
    if (isNonUserDismissal(row.content)) {
      skippedNonUser += 1;
      continue;
    }
    if (!draftTextFromCommentContent(row.content)) {
      empty += 1;
      continue;
    }
    const decision = row.status === "resolved" ? "accepted" : "dismissed";
    const item = planOutcomeCapture({
      documentType: "equipment_lifecycle_report",
      reportId: row.reportId,
      documentNo: report.documentNo,
      reportMetadata: report.metadata,
      suggestionId: row.id,
      section: row.section,
      contentPath: row.contentPath,
      commentContent: row.content,
      decision,
    });
    if (!item) continue;
    wouldWrite += 1;
    if (write) {
      await upsertElrDatasetItem(item);
    }
  }
  console.log(
    `backfill ${write ? "wrote" : "dry-run"}: ${wouldWrite} item(s), skipped ${skippedOpen} open, ${skippedNonUser} already_present/superseded, ${empty} empty, ${elrReports.length} ELR report(s).`
  );
  if (!write) {
    console.log("Pass --write to ingest those items (copies customer drafts).");
  }
}

async function main(): Promise<void> {
  const args = parseElrEvalArgs(process.argv.slice(2));
  printTarget();
  const cases = args.judge || args.calibrate || args.experiment ? allCases() : [...ELR_GOLD_CASES];

  if (args.dryRun) {
    console.log(`elr-eval dry-run: ${ELR_GOLD_CASES.length} public gold case(s)`);
    console.log(
      `judge: ${ELR_JUDGE_MODEL_SPEC.provider}/${ELR_JUDGE_MODEL_SPEC.modelId}`
    );
    console.log(
      "capture: always on when Langfuse keys exist (no ELR_DATASET_CAPTURE kill switch)"
    );
    for (const entry of ELR_GOLD_CASES) {
      console.log(
        `  ${elrGoldDatasetName(entry.dataset).padEnd(28)} ${entry.id}`
      );
    }
    console.log("commands: --setup --sync-gold | --judge --calibrate | --backfill | --list");
    return;
  }

  if ((args.setup || args.syncGold || args.list || args.experiment) && !isLangfuseEnabled()) {
    console.log(
      "Langfuse keys missing (LANGFUSE_PUBLIC_KEY / LANGFUSE_SECRET_KEY). Local --judge / --calibrate still run."
    );
  }

  if (args.setup && isLangfuseEnabled()) {
    await ensureDatasets();
  }
  if (args.syncGold && isLangfuseEnabled()) {
    if (!args.setup) await ensureDatasets();
    await syncGold([...ELR_GOLD_CASES]);
  }
  if (args.judge || args.calibrate) {
    // One Neon pass. `--judge --calibrate` used to score every gold case twice.
    const rows = await evaluateGoldCases(cases);
    if (args.calibrate) {
      printCalibration(rows, elrJudgeCredentialsAvailable());
    }
  }
  if (args.experiment && isLangfuseEnabled()) {
    await runExperiment(cases);
  }
  if (args.backfill) {
    await runBackfill(args.write);
  }
  if (args.list && isLangfuseEnabled()) {
    await listDatasets();
  }
}

const isDirect =
  process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isDirect) {
  main().catch((err) => {
    console.error(err);
    process.exitCode = 1;
  });
}
