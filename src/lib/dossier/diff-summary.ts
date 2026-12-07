import { z } from "zod";
import { describeDocumentChange, type SnapshotDiff } from "@/lib/dossier/snapshot-diff";

/**
 * Plain-language summary of what changed between two snapshots, for the
 * Compare tab. The model reads only the facts gathered here (finding
 * titles, document revisions and the text that changed in them, scope
 * changes, checks that ran in one snapshot only); without a model the
 * same facts give a rule-written summary.
 */

export const DIFF_SUMMARY_FAMILY = "snapshot_summary";
export const DIFF_SUMMARY_PROMPT_VERSION = "snapshot-summary-v1";

export type DiffSummary = { source: "ai" | "rules"; headline: string; points: string[] };

export const diffSummarySchema = z.object({
  headline: z.string().min(1).max(300),
  points: z.array(z.string().min(1).max(400)).max(6),
});

export type TextChange = { docNumber: string | null; title: string | null; removed: string[]; added: string[] };

export type CheckRunsChange = {
  /** Checks that ran in the later snapshot but not in the earlier one. */
  newChecks: string[];
  /** Checks that ran earlier but not in the later snapshot. */
  droppedChecks: string[];
  ruleSetChanged: { from: string; to: string } | null;
  catalogueChanged: { from: string; to: string } | null;
};

export type DiffSummaryFacts = {
  from: string;
  to: string;
  diff: SnapshotDiff;
  textChanges: TextChange[];
  checks: CheckRunsChange;
};

type CheckRun = { checkId: string; skipped: string | null; error: string | null };

/** Checks that ran (not skipped, no error) in one snapshot and not the other, and engine version changes. */
export function checkRunsChange(
  from: { checkRuns: CheckRun[]; ruleSetVersion: string; catalogueVersion: string },
  to: { checkRuns: CheckRun[]; ruleSetVersion: string; catalogueVersion: string }
): CheckRunsChange {
  const ran = (runs: CheckRun[]) => new Set(runs.filter((r) => !r.skipped && !r.error).map((r) => r.checkId));
  const before = ran(from.checkRuns);
  const after = ran(to.checkRuns);
  return {
    newChecks: [...after].filter((id) => !before.has(id)),
    droppedChecks: [...before].filter((id) => !after.has(id)),
    ruleSetChanged: from.ruleSetVersion !== to.ruleSetVersion ? { from: from.ruleSetVersion, to: to.ruleSetVersion } : null,
    catalogueChanged: from.catalogueVersion !== to.catalogueVersion ? { from: from.catalogueVersion, to: to.catalogueVersion } : null,
  };
}

const MAX_TITLES = 25;
const MAX_LINES_PER_DOC = 12;

const list = (items: string[], max = MAX_TITLES) => [...items.slice(0, max), ...(items.length > max ? [`… and ${items.length - max} more`] : [])];

/** The facts, as the text the model reads (also the cache key input). */
export function diffSummaryInput(facts: DiffSummaryFacts): string {
  const { diff, checks } = facts;
  const sections: string[] = [`Earlier snapshot: ${facts.from}. Later snapshot: ${facts.to}.`];
  const findingLine = (f: { checkId: string; title: string }) => `- [${f.checkId}] ${f.title}`;
  sections.push(`Findings verified (closed by the revisions): ${diff.verified.length}`, ...list(diff.verified.map((v) => findingLine(v.finding))));
  sections.push(`Findings new in the later snapshot: ${diff.added.length}`, ...list(diff.added.map(findingLine)));
  sections.push(`Findings reopened (verified before, back again): ${diff.reopened.length}`, ...list(diff.reopened.map(findingLine)));
  sections.push(`Findings no longer raised but not fixed (had been rejected): ${diff.noLongerRaised.length}`, ...list(diff.noLongerRaised.map(findingLine)));
  sections.push(`Findings still open: ${diff.stillOpen.length}`);
  sections.push(`Documents changed: ${diff.documents.length}`, ...diff.documents.map((d) => `- ${describeDocumentChange(d)}${d.title ? ` (${d.title})` : ""}`));
  for (const change of facts.textChanges) {
    sections.push(`Text changed in ${change.docNumber ?? change.title ?? "a document"}:`);
    sections.push(...list(change.removed.map((l) => `  removed: ${l}`), MAX_LINES_PER_DOC), ...list(change.added.map((l) => `  added: ${l}`), MAX_LINES_PER_DOC));
  }
  sections.push(`Scope changes: ${diff.scopeChanges.length}`, ...diff.scopeChanges.map((c) => `- ${c.label}: ${c.from || "(empty)"} → ${c.to || "(empty)"}`));
  if (checks.newChecks.length) sections.push(`Checks that ran only in the later snapshot: ${checks.newChecks.join(", ")}`);
  if (checks.droppedChecks.length) sections.push(`Checks that ran only in the earlier snapshot: ${checks.droppedChecks.join(", ")}`);
  if (checks.ruleSetChanged) sections.push(`Check rules updated: ${checks.ruleSetChanged.from} → ${checks.ruleSetChanged.to}`);
  if (checks.catalogueChanged) sections.push(`Requirement catalogue updated: ${checks.catalogueChanged.from} → ${checks.catalogueChanged.to}`);
  return sections.join("\n");
}

export function diffSummaryPrompt(input: string): string {
  return [
    "You summarise what changed between two runs of a regulatory technical-documentation gap check, for a regulatory affairs reviewer.",
    "Use only the facts below. Do not guess causes the facts do not show. Name documents by their numbers and requirements by check id only when it helps.",
    "Return a one-sentence headline and up to 6 short points, most important first: what the document revisions fixed, what they broke or introduced, what is new and why (changed text, a scope change, or checks that did not run before), and anything reopened.",
    "When no document changed but findings did, say so plainly and give the reason the facts show (new checks, updated rules, scope change).",
    "Plain sentences, no markdown, no counts the reviewer can already see unless they explain something.",
    "",
    "FACTS",
    input,
  ].join("\n");
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

/** Rule-written summary from the same facts (no model, or the model gave nothing usable). */
export function rulesDiffSummary(facts: DiffSummaryFacts): DiffSummary {
  const { diff, checks } = facts;
  const points: string[] = [];
  const revised = diff.documents.filter((d) => d.change === "revised");
  const added = diff.documents.filter((d) => d.change === "added");
  const removed = diff.documents.filter((d) => d.change === "removed");

  const docPart = diff.documents.length
    ? [revised.length && `${plural(revised.length, "document")} revised`, added.length && `${added.length} added`, removed.length && `${removed.length} removed`].filter(Boolean).join(", ")
    : "No documents changed";
  const findingPart = [
    diff.verified.length && `${diff.verified.length} verified`,
    diff.added.length && `${diff.added.length} new`,
    diff.reopened.length && `${diff.reopened.length} reopened`,
  ]
    .filter(Boolean)
    .join(", ");
  const headline = `${docPart}${findingPart ? `; findings: ${findingPart}` : "; no finding closed or raised"}.`;

  if (revised.length) points.push(`Revised: ${revised.map((d) => describeDocumentChange(d)).join("; ")}.`);
  if (added.length || removed.length) points.push(`${[...added, ...removed].map((d) => describeDocumentChange(d)).join("; ")}.`);
  if (diff.verified.length) points.push(`Closed: ${diff.verified.slice(0, 3).map((v) => v.finding.title).join("; ")}${diff.verified.length > 3 ? "; …" : ""}.`);
  if (diff.added.length) {
    const why =
      diff.documents.length === 0 && checks.newChecks.length
        ? ` No document changed: ${plural(checks.newChecks.length, "check")} ran for the first time (${checks.newChecks.join(", ")}).`
        : "";
    points.push(`New: ${diff.added.slice(0, 3).map((f) => f.title).join("; ")}${diff.added.length > 3 ? "; …" : ""}.${why}`);
  }
  if (diff.reopened.length) points.push(`Back again: ${diff.reopened.slice(0, 3).map((f) => f.title).join("; ")}.`);
  if (diff.scopeChanges.length) points.push(`Scope changed: ${diff.scopeChanges.map((c) => `${c.label} ${c.from || "(empty)"} → ${c.to || "(empty)"}`).join("; ")}.`);
  if (checks.ruleSetChanged || checks.catalogueChanged) points.push("The check rules or the requirement catalogue were updated between the two runs.");
  return { source: "rules", headline, points: points.slice(0, 6) };
}
