import { diffLines } from "diff";
import { inArray } from "drizzle-orm";
import { db } from "@/db";
import { dossierDocumentVersions, dossierSnapshots, type DossierRow } from "@/db/schema";
import type { WorkspaceUser } from "@/lib/auth/workspace-user";
import { snapshotName } from "@/lib/dossier/dto";
import {
  checkRunsChange,
  DIFF_SUMMARY_FAMILY,
  DIFF_SUMMARY_PROMPT_VERSION,
  diffSummaryInput,
  diffSummaryPrompt,
  diffSummarySchema,
  rulesDiffSummary,
  type DiffSummary,
  type TextChange,
} from "@/lib/dossier/diff-summary";
import { documentKey } from "@/lib/dossier/snapshot-diff";
import { dossierLlmRunner } from "@/lib/dossier/server/llm";
import { loadSnapshotDiff, snapshotVersions } from "@/lib/dossier/server/snapshot-diff";
import { loadVersionText } from "@/lib/dossier/server/version-text";

const MAX_DOCS_WITH_TEXT = 8;
const MAX_LINE = 240;

const lines = (value: string) =>
  value
    .split("\n")
    .map((l) => l.replace(/\s+/g, " ").trim())
    .filter(Boolean)
    .map((l) => (l.length > MAX_LINE ? `${l.slice(0, MAX_LINE)}…` : l));

/** Lines removed and added between two versions of each revised document (body text). */
async function textChanges(fromVersionIds: string[], toVersionIds: string[]): Promise<TextChange[]> {
  const [before, after] = await Promise.all([snapshotVersions(fromVersionIds), snapshotVersions(toVersionIds)]);
  const previous = new Map(before.map((v) => [documentKey(v), v]));
  const pairs = after
    .map((v) => ({ to: v, from: previous.get(documentKey(v)) }))
    .filter((p): p is { to: (typeof after)[number]; from: (typeof before)[number] } => Boolean(p.from) && p.from!.versionId !== p.to.versionId)
    .slice(0, MAX_DOCS_WITH_TEXT);
  if (pairs.length === 0) return [];
  const ids = pairs.flatMap((p) => [p.from.versionId, p.to.versionId]);
  const rows = await db
    .select({ id: dossierDocumentVersions.id, assetId: dossierDocumentVersions.assetId, mimeType: dossierDocumentVersions.mimeType, sha256: dossierDocumentVersions.sha256 })
    .from(dossierDocumentVersions)
    .where(inArray(dossierDocumentVersions.id, ids));
  const byId = new Map(rows.map((r) => [r.id, r]));
  const out: TextChange[] = [];
  for (const pair of pairs) {
    const a = byId.get(pair.from.versionId);
    const b = byId.get(pair.to.versionId);
    if (!a || !b) continue;
    const [textA, textB] = await Promise.all([loadVersionText(a), loadVersionText(b)]);
    const removed: string[] = [];
    const added: string[] = [];
    for (const part of diffLines(lines(textA.body).join("\n") + "\n", lines(textB.body).join("\n") + "\n")) {
      if (part.removed) removed.push(...lines(part.value));
      else if (part.added) added.push(...lines(part.value));
    }
    if (removed.length || added.length) out.push({ docNumber: pair.to.docNumber, title: pair.to.title, removed, added });
  }
  return out;
}

/**
 * Summary of the change between two snapshots (defaults as the Compare tab:
 * the latest against the one before). The model's answer is cached by its
 * facts, so re-opening the tab costs nothing; without a model, or when it
 * gives nothing usable, the rule-written summary is returned.
 */
export async function summarizeSnapshotDiff(input: { dossier: DossierRow; user: WorkspaceUser; from?: string; to?: string }): Promise<DiffSummary | null> {
  const view = await loadSnapshotDiff(input.dossier, { from: input.from, to: input.to });
  if (!view.diff || !view.from || !view.to) return null;
  const rows = await db.select().from(dossierSnapshots).where(inArray(dossierSnapshots.id, [view.from.id, view.to.id]));
  const from = rows.find((r) => r.id === view.from!.id)!;
  const to = rows.find((r) => r.id === view.to!.id)!;
  const facts = {
    from: snapshotName(view.from),
    to: snapshotName(view.to),
    diff: view.diff,
    textChanges: view.diff.documents.some((d) => d.change === "revised") ? await textChanges(from.versionIds, to.versionIds) : [],
    checks: checkRunsChange(from, to),
  };
  const rules = rulesDiffSummary(facts);
  try {
    const llm = await dossierLlmRunner(input.user.id);
    if (!llm) return rules;
    const factsText = diffSummaryInput(facts);
    const answer = await llm.run(
      { family: DIFF_SUMMARY_FAMILY, promptVersion: DIFF_SUMMARY_PROMPT_VERSION, input: factsText, prompt: diffSummaryPrompt(factsText) },
      diffSummarySchema
    );
    return answer ? { source: "ai", headline: answer.headline, points: answer.points } : rules;
  } catch (error) {
    console.warn("[dossier] snapshot summary fell back to rules", error);
    return rules;
  }
}
