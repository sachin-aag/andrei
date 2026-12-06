import { and, eq, inArray, isNull, notInArray, sql } from "drizzle-orm";
import { db } from "@/db";
import {
  dossierDocNumberPatterns,
  dossierDocuments,
  dossierDocumentVersions,
  dossierQueueItems,
  dossierSlotAssignments,
  type DossierRow,
} from "@/db/schema";
import { auditActorFromUser, recordAuditEvent } from "@/lib/audit";
import type { WorkspaceUser } from "@/lib/auth/workspace-user";
import { isAutoAccepted, runOnboardingPipeline } from "@/lib/dossier/classify/pipeline";
import { docNumberPrefix } from "@/lib/dossier/classify/slot-rules";
import { parseStoredScope } from "@/lib/dossier/scope";
import { loadVersionText } from "@/lib/dossier/server/version-text";

export type ClassifySummary = {
  files: number;
  /** File counts: autoAccepted + toConfirm + unclassified = files. */
  autoAccepted: number;
  toConfirm: number;
  unclassified: number;
  documents: number;
  conflicts: number;
};

/**
 * Runs the onboarding pipeline over every readable file and stores the
 * result. Human decisions win: confirmed / rejected / user assignments,
 * pinned current versions and resolved queue items are never overwritten.
 */
export async function classifyDossier(input: {
  user: WorkspaceUser;
  dossier: DossierRow;
}): Promise<ClassifySummary> {
  const { dossier, user } = input;
  const versions = await db
    .select()
    .from(dossierDocumentVersions)
    .where(
      and(
        eq(dossierDocumentVersions.dossierId, dossier.id),
        eq(dossierDocumentVersions.readState, "ok"),
        isNull(dossierDocumentVersions.deletedAt)
      )
    );

  const files = await Promise.all(
    versions.map(async (version) => ({
      id: version.id,
      filename: version.filename,
      relativePath: version.relativePath,
      sha256: version.sha256,
      uploadedAt: version.uploadedAt.toISOString(),
      text: await loadVersionText(version),
    }))
  );
  const learnedPatterns = await db
    .select({ pattern: dossierDocNumberPatterns.pattern, slotKey: dossierDocNumberPatterns.slotKey })
    .from(dossierDocNumberPatterns)
    .where(eq(dossierDocNumberPatterns.dossierId, dossier.id));
  const scope = parseStoredScope(dossier.scope);
  const result = runOnboardingPipeline({
    files,
    scope: { basicUdiDis: scope.basicUdiDis, tradeName: scope.tradeName, product: scope.product },
    learnedPatterns,
  });

  await db.transaction(async (tx) => {
    // One classification write per dossier at a time (uploads and the
    // "processing settled" re-run can overlap).
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`dossier-classify:${dossier.id}`}))`);
    // Logical documents (one per doc number) and the current version.
    const existingDocs = await tx
      .select()
      .from(dossierDocuments)
      .where(eq(dossierDocuments.dossierId, dossier.id));
    const docIdByNumber = new Map(existingDocs.flatMap((doc) => (doc.docNumber ? [[doc.docNumber, doc] as const] : [])));
    for (const doc of result.documents) {
      const existing = docIdByNumber.get(doc.docNumber);
      const currentVersionId =
        existing?.currentPinned && existing.currentVersionId && doc.versionIds.includes(existing.currentVersionId)
          ? existing.currentVersionId
          : doc.currentVersionId;
      if (existing) {
        await tx
          .update(dossierDocuments)
          .set({ title: doc.title, currentVersionId, updatedAt: new Date() })
          .where(eq(dossierDocuments.id, existing.id));
      } else {
        const [created] = await tx
          .insert(dossierDocuments)
          .values({ dossierId: dossier.id, docNumber: doc.docNumber, title: doc.title, currentVersionId })
          .returning();
        docIdByNumber.set(doc.docNumber, created!);
      }
    }

    // Doc control on each version.
    for (const file of result.files) {
      const control = file.docControl;
      await tx
        .update(dossierDocumentVersions)
        .set({
          documentId: control.docNumber ? (docIdByNumber.get(control.docNumber)?.id ?? null) : null,
          revision: control.revision,
          issueDate: control.issueDate,
          approver: control.approver,
          docControl: { sources: control.sources, conflicts: control.conflicts },
        })
        .where(eq(dossierDocumentVersions.id, file.id));
    }

    // Machine suggestions are updated in place (stable ids: a queue the user
    // loaded before this run can still confirm them), new ones inserted and
    // stale ones dropped. Human decisions are never touched: every write is
    // guarded by a machine state, so a confirm that commits mid-run wins.
    const versionIds = result.files.map((file) => file.id);
    const existing = versionIds.length
      ? await tx
          .select({
            id: dossierSlotAssignments.id,
            versionId: dossierSlotAssignments.versionId,
            slotKey: dossierSlotAssignments.slotKey,
            state: dossierSlotAssignments.state,
            method: dossierSlotAssignments.method,
          })
          .from(dossierSlotAssignments)
          .where(inArray(dossierSlotAssignments.versionId, versionIds))
      : [];
    const isMachine = (row: (typeof existing)[number]) =>
      (row.state === "auto_accepted" || row.state === "queued") && row.method !== "user";
    const byKey = new Map(existing.map((row) => [`${row.versionId}|${row.slotKey}`, row]));
    const stillSuggested = new Set<string>();
    const machineGuard = and(
      inArray(dossierSlotAssignments.state, ["auto_accepted", "queued"]),
      sql`${dossierSlotAssignments.method} <> 'user'`
    );
    for (const file of result.files) {
      const auto = isAutoAccepted(file, result.conflicts);
      for (const suggestion of file.suggestions) {
        const key = `${file.id}|${suggestion.slot}`;
        stillSuggested.add(key);
        const row = byKey.get(key);
        const values = {
          sectionAnchor: suggestion.sectionAnchor,
          confidence: suggestion.confidence,
          evidenceQuote: suggestion.evidenceQuote,
          state: auto ? ("auto_accepted" as const) : ("queued" as const),
        };
        if (row) {
          if (!isMachine(row)) continue;
          await tx
            .update(dossierSlotAssignments)
            .set(values)
            .where(and(eq(dossierSlotAssignments.id, row.id), machineGuard));
          continue;
        }
        await tx
          .insert(dossierSlotAssignments)
          .values({ dossierId: dossier.id, versionId: file.id, slotKey: suggestion.slot, method: "rule", ...values })
          .onConflictDoNothing();
      }
    }
    const stale = existing.filter((row) => isMachine(row) && !stillSuggested.has(`${row.versionId}|${row.slotKey}`));
    if (stale.length > 0) {
      await tx.delete(dossierSlotAssignments).where(
        and(
          inArray(
            dossierSlotAssignments.id,
            stale.map((row) => row.id)
          ),
          machineGuard
        )
      );
    }

    // Queue conflicts: upsert current ones, drop unresolved ones that went away.
    const keys = result.conflicts.map((conflict) => conflict.key);
    for (const conflict of result.conflicts) {
      await tx
        .insert(dossierQueueItems)
        .values({
          dossierId: dossier.id,
          key: conflict.key,
          kind: conflict.kind,
          docNumber: conflict.docNumber,
          versionIds: conflict.versionIds,
          detail: conflict.detail,
        })
        .onConflictDoUpdate({
          target: [dossierQueueItems.dossierId, dossierQueueItems.key],
          set: { versionIds: conflict.versionIds, detail: conflict.detail, updatedAt: new Date() },
        });
    }
    await tx
      .delete(dossierQueueItems)
      .where(
        and(
          eq(dossierQueueItems.dossierId, dossier.id),
          isNull(dossierQueueItems.resolvedAt),
          keys.length > 0 ? notInArray(dossierQueueItems.key, keys) : sql`true`
        )
      );
  });

  const summary: ClassifySummary = {
    files: result.files.length,
    autoAccepted: result.files.filter((file) => isAutoAccepted(file, result.conflicts)).length,
    toConfirm: result.files.filter((file) => file.suggestions.length > 0 && !isAutoAccepted(file, result.conflicts)).length,
    unclassified: result.files.filter((file) => file.suggestions.length === 0).length,
    documents: result.documents.length,
    conflicts: result.conflicts.length,
  };
  await recordAuditEvent({
    actor: auditActorFromUser(user),
    action: "dossier_classification_changed",
    entityType: "dossier",
    entityId: dossier.id,
    summary: `Classification run: ${summary.autoAccepted} auto-accepted, ${summary.toConfirm} to confirm, ${summary.unclassified} unclassified`,
    newValue: summary,
    metadata: { method: "rules" },
  });
  return summary;
}

/** Remember a confirmed doc-number prefix → slot within this dossier only. */
export async function learnDocNumberPattern(input: {
  dossierId: string;
  versionId: string;
  slotKey: string;
}): Promise<void> {
  const [version] = await db
    .select({ documentId: dossierDocumentVersions.documentId })
    .from(dossierDocumentVersions)
    .where(eq(dossierDocumentVersions.id, input.versionId))
    .limit(1);
  if (!version?.documentId) return;
  const [doc] = await db
    .select({ docNumber: dossierDocuments.docNumber })
    .from(dossierDocuments)
    .where(eq(dossierDocuments.id, version.documentId))
    .limit(1);
  const prefix = doc?.docNumber ? docNumberPrefix(doc.docNumber) : null;
  if (!prefix) return;
  await db
    .insert(dossierDocNumberPatterns)
    .values({ dossierId: input.dossierId, pattern: prefix, slotKey: input.slotKey, learnedFromVersionId: input.versionId })
    .onConflictDoNothing();
}

/** True when a readable file has not been through classification yet (doc control never written). */
export async function hasUnclassifiedVersions(dossierId: string): Promise<boolean> {
  const [row] = await db
    .select({ id: dossierDocumentVersions.id })
    .from(dossierDocumentVersions)
    .where(
      and(
        eq(dossierDocumentVersions.dossierId, dossierId),
        eq(dossierDocumentVersions.readState, "ok"),
        isNull(dossierDocumentVersions.deletedAt),
        sql`${dossierDocumentVersions.docControl} = '{}'::jsonb`
      )
    )
    .limit(1);
  return row != null;
}
