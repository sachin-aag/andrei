import { and, desc, eq, gt, inArray, isNull, lt, max } from "drizzle-orm";
import { db } from "@/db";
import {
  dossierDocuments,
  dossierDocumentVersions,
  dossierFindings,
  dossierSlotAssignments,
  dossierSnapshots,
  type DossierRow,
} from "@/db/schema";
import { auditActorFromUser, recordAuditEvent } from "@/lib/audit";
import type { WorkspaceUser } from "@/lib/auth/workspace-user";
import { catalogueVersionFor } from "@/lib/dossier/catalogue";
import { activeFrameworks } from "@/lib/dossier/frameworks";
import { parseIndexRegister } from "@/lib/dossier/classify/index-register";
import { buildCheckContext } from "@/lib/dossier/engine/context";
import { findingDocNumbers, findingFingerprint } from "@/lib/dossier/engine/fingerprint";
import { DOSSIER_PROMPT_VERSIONS } from "@/lib/dossier/engine/prompts";
import { DOSSIER_RULESET_VERSION, runDossierChecks } from "@/lib/dossier/engine/run";
import type { CheckDocument } from "@/lib/dossier/engine/types";
import { parseStoredScope } from "@/lib/dossier/scope";
import { classifyDossier, hasUnclassifiedVersions } from "@/lib/dossier/server/classify";
import { dossierLlmRunner } from "@/lib/dossier/server/llm";
import { loadDossierQueue } from "@/lib/dossier/server/queue";
import { touchDossier } from "@/lib/dossier/server/dossiers";
import { loadVersionText } from "@/lib/dossier/server/version-text";

/**
 * A snapshot still "running" after this long was abandoned (the request
 * outlived the route's 300 s limit or the server restarted).
 */
export const STALE_RUN_MS = 6 * 60 * 1000;

export type FreezeResult =
  | { ok: true; snapshotId: string; findings: number }
  | { ok: false; status: 409 | 500; error: string; code?: "scope_not_confirmed" };

/** Marks abandoned "running" snapshots as failed so they never sit on "running" forever. */
export async function failAbandonedSnapshots(dossierId: string): Promise<void> {
  await db
    .update(dossierSnapshots)
    .set({ status: "failed", error: "The run stopped before it finished (timed out or the server restarted)" })
    .where(
      and(
        eq(dossierSnapshots.dossierId, dossierId),
        eq(dossierSnapshots.status, "running"),
        lt(dossierSnapshots.createdAt, new Date(Date.now() - STALE_RUN_MS))
      )
    );
}

/**
 * Freezes the dossier's working state (current revision of every
 * document, slots, scope) and runs every check on it. Review decisions on
 * findings with the same fingerprint carry over from the last snapshot.
 */
export async function freezeSnapshot(input: {
  user: WorkspaceUser;
  dossier: DossierRow;
  label: string;
}): Promise<FreezeResult> {
  const { user, dossier } = input;
  // Checks compare documents with the scope; unconfirmed reference values
  // would turn guesses into findings.
  if (dossier.scopeConfirmedAt == null) {
    return {
      ok: false,
      status: 409,
      code: "scope_not_confirmed",
      error: "The scope changed since it was confirmed. Confirm it again on the Scope tab, then run the checks.",
    };
  }
  await failAbandonedSnapshots(dossier.id);
  const running = await db
    .select({ id: dossierSnapshots.id })
    .from(dossierSnapshots)
    .where(
      and(
        eq(dossierSnapshots.dossierId, dossier.id),
        eq(dossierSnapshots.status, "running"),
        gt(dossierSnapshots.createdAt, new Date(Date.now() - STALE_RUN_MS))
      )
    )
    .limit(1);
  if (running.length > 0) return { ok: false, status: 409, error: "Checks are already running for this dossier." };

  // Files uploaded since the last sort must be grouped first (current revisions).
  if (await hasUnclassifiedVersions(dossier.id)) await classifyDossier({ user, dossier });

  const [{ seq } = { seq: 0 }] = await db
    .select({ seq: max(dossierSnapshots.seq) })
    .from(dossierSnapshots)
    .where(eq(dossierSnapshots.dossierId, dossier.id))
    .then((rows) => rows.map((row) => ({ seq: row.seq ?? 0 })));
  const scope = parseStoredScope(dossier.scope);
  const llm = await dossierLlmRunner(user.id);
  const [snapshot] = await db
    .insert(dossierSnapshots)
    .values({
      dossierId: dossier.id,
      seq: seq + 1,
      // No label → none: the banner already says "S2".
      label: input.label.trim(),
      scope,
      ruleSetVersion: DOSSIER_RULESET_VERSION,
      catalogueVersion: catalogueVersionFor(activeFrameworks(scope)),
      promptVersions: DOSSIER_PROMPT_VERSIONS,
      modelId: llm?.modelId ?? null,
      createdBy: user.id,
    })
    .returning();

  try {
    const { documents, otherDocNumbers, register, versionIds } = await loadCheckDocuments(dossier.id);
    const queue = await loadDossierQueue(dossier);
    const ctx = buildCheckContext({
      scope,
      documents,
      otherDocNumbers,
      register,
      slots: queue.slots.map((slot) => ({ key: slot.key, label: slot.label, state: slot.state, reason: slot.reason })),
      llm,
    });
    const engine = await runDossierChecks(ctx);

    const previous = await previousReviews(dossier.id, snapshot!.id);
    const seen = new Set<string>();
    const rows = engine.findings.flatMap((finding) => {
      const fingerprint = findingFingerprint(finding);
      if (seen.has(fingerprint)) return [];
      seen.add(fingerprint);
      const review = previous.get(fingerprint);
      return [
        {
          snapshotId: snapshot!.id,
          dossierId: dossier.id,
          checkId: finding.checkId,
          fingerprint,
          severity: finding.severity,
          kind: finding.kind,
          method: finding.method,
          needsExpert: finding.needsExpert,
          fieldType: finding.fieldType,
          subjectKey: finding.subjectKey,
          title: finding.title,
          message: finding.message,
          referenceValue: finding.referenceValue,
          citations: finding.citations,
          docNumbers: findingDocNumbers(finding),
          catalogueRefs: finding.catalogueRefs,
          markets: finding.markets ?? [],
          ...(review ?? {}),
        },
      ];
    });
    if (rows.length > 0) await db.insert(dossierFindings).values(rows);
    await db
      .update(dossierSnapshots)
      .set({ status: "complete", versionIds, checkRuns: engine.runs, completedAt: new Date() })
      .where(eq(dossierSnapshots.id, snapshot!.id));
    await touchDossier(dossier.id);
    await recordAuditEvent({
      actor: auditActorFromUser(user),
      action: "dossier_snapshot_frozen",
      entityType: "dossier",
      entityId: dossier.id,
      summary: `Snapshot S${snapshot!.seq}${snapshot!.label ? ` "${snapshot!.label}"` : ""}: ${rows.length} findings on ${versionIds.length} files`,
      newValue: { snapshotId: snapshot!.id, seq: snapshot!.seq, findings: rows.length, runs: engine.runs },
      metadata: { ruleSetVersion: DOSSIER_RULESET_VERSION, catalogueVersion: snapshot!.catalogueVersion, modelId: llm?.modelId ?? null },
    });
    return { ok: true, snapshotId: snapshot!.id, findings: rows.length };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    await db.update(dossierSnapshots).set({ status: "failed", error: message }).where(eq(dossierSnapshots.id, snapshot!.id));
    console.error("Dossier snapshot failed", error);
    return { ok: false, status: 500, error: "The checks could not finish. Try again; the error was logged." };
  }
}

/** Current revision of every logical document plus unidentified files, with their slots and text. */
export async function loadCheckDocuments(dossierId: string): Promise<{
  documents: CheckDocument[];
  otherDocNumbers: string[];
  register: { versionId: string; entries: ReturnType<typeof parseIndexRegister> } | null;
  versionIds: string[];
}> {
  const [versions, documents] = await Promise.all([
    db
      .select()
      .from(dossierDocumentVersions)
      .where(
        and(
          eq(dossierDocumentVersions.dossierId, dossierId),
          eq(dossierDocumentVersions.readState, "ok"),
          isNull(dossierDocumentVersions.deletedAt)
        )
      ),
    db.select().from(dossierDocuments).where(eq(dossierDocuments.dossierId, dossierId)),
  ]);
  const docById = new Map(documents.map((doc) => [doc.id, doc]));
  const current = versions.filter((version) => {
    const doc = version.documentId ? docById.get(version.documentId) : undefined;
    return !doc || doc.currentVersionId === version.id;
  });
  const otherDocNumbers = versions
    .filter((version) => !current.includes(version))
    .map((version) => (version.documentId ? docById.get(version.documentId)?.docNumber : null))
    .filter((n): n is string => Boolean(n));
  const assignments = current.length
    ? await db
        .select({ versionId: dossierSlotAssignments.versionId, slotKey: dossierSlotAssignments.slotKey })
        .from(dossierSlotAssignments)
        .where(
          and(
            inArray(
              dossierSlotAssignments.versionId,
              current.map((v) => v.id)
            ),
            // Unconfirmed suggestions are the best available guess; the snapshot banner says how many.
            inArray(dossierSlotAssignments.state, ["auto_accepted", "confirmed", "queued"])
          )
        )
    : [];
  const slotsByVersion = new Map<string, string[]>();
  for (const a of assignments) slotsByVersion.set(a.versionId, [...(slotsByVersion.get(a.versionId) ?? []), a.slotKey]);

  const checkDocuments: CheckDocument[] = await Promise.all(
    current.map(async (version) => {
      const doc = version.documentId ? docById.get(version.documentId) : undefined;
      return {
        versionId: version.id,
        docNumber: doc?.docNumber ?? null,
        title: doc?.title ?? null,
        filename: version.filename,
        revision: version.revision,
        issueDate: version.issueDate,
        slots: [...new Set(slotsByVersion.get(version.id) ?? [])],
        text: await loadVersionText(version),
      };
    })
  );
  const index = checkDocuments.find((doc) => doc.slots.includes("dossier_index"));
  const register = index ? { versionId: index.versionId, entries: parseIndexRegister(index.text.body) } : null;
  return { documents: checkDocuments, otherDocNumbers, register, versionIds: current.map((v) => v.id) };
}

async function previousReviews(dossierId: string, excludeSnapshotId: string) {
  const [last] = await db
    .select({ id: dossierSnapshots.id })
    .from(dossierSnapshots)
    .where(and(eq(dossierSnapshots.dossierId, dossierId), eq(dossierSnapshots.status, "complete")))
    .orderBy(desc(dossierSnapshots.seq))
    .limit(1);
  const reviews = new Map<
    string,
    Pick<typeof dossierFindings.$inferInsert, "state" | "reviewerId" | "reviewerName" | "reviewNote" | "reviewedAt" | "resolution">
  >();
  if (!last || last.id === excludeSnapshotId) return reviews;
  const rows = await db
    .select()
    .from(dossierFindings)
    .where(eq(dossierFindings.snapshotId, last.id));
  for (const row of rows) {
    if (row.state === "open") continue;
    reviews.set(row.fingerprint, {
      state: row.state,
      reviewerId: row.reviewerId,
      reviewerName: row.reviewerName,
      reviewNote: row.reviewNote,
      reviewedAt: row.reviewedAt,
      resolution: row.resolution,
    });
  }
  return reviews;
}
