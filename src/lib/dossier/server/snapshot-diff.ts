import { and, asc, desc, eq, inArray, isNull, lt, ne } from "drizzle-orm";
import { db } from "@/db";
import {
  dossierDocuments,
  dossierDocumentVersions,
  dossierFindings,
  dossierSlotAssignments,
  dossierSnapshots,
  type DossierRow,
  type DossierSnapshotRow,
} from "@/db/schema";
import { parseStoredScope } from "@/lib/dossier/scope";
import {
  diffDocuments,
  diffSnapshots,
  type DiffFinding,
  type DiffSide,
  type DiffVersion,
  type DocumentChange,
  type SnapshotDiff,
} from "@/lib/dossier/snapshot-diff";

export type SnapshotRef = { id: string; seq: number; label: string; createdAt: string; fileCount: number; findings: number };

export type SnapshotDiffView = {
  snapshots: SnapshotRef[];
  from: SnapshotRef | null;
  to: SnapshotRef | null;
  diff: SnapshotDiff | null;
};

async function completeSnapshots(dossierId: string) {
  return db
    .select()
    .from(dossierSnapshots)
    .where(and(eq(dossierSnapshots.dossierId, dossierId), eq(dossierSnapshots.status, "complete")))
    .orderBy(asc(dossierSnapshots.seq));
}

async function findingsOf(snapshotId: string): Promise<DiffFinding[]> {
  const rows = await db
    .select({
      id: dossierFindings.id,
      fingerprint: dossierFindings.fingerprint,
      checkId: dossierFindings.checkId,
      severity: dossierFindings.severity,
      title: dossierFindings.title,
      docNumbers: dossierFindings.docNumbers,
      state: dossierFindings.state,
    })
    .from(dossierFindings)
    .where(eq(dossierFindings.snapshotId, snapshotId));
  return rows;
}

export async function snapshotVersions(versionIds: string[]): Promise<DiffVersion[]> {
  if (versionIds.length === 0) return [];
  // Snapshots keep their versions even after a file is deleted from the working dossier.
  const [rows, slots] = await Promise.all([
    db
      .select({
        versionId: dossierDocumentVersions.id,
        filename: dossierDocumentVersions.filename,
        revision: dossierDocumentVersions.revision,
        docNumber: dossierDocuments.docNumber,
        title: dossierDocuments.title,
      })
      .from(dossierDocumentVersions)
      .leftJoin(dossierDocuments, eq(dossierDocuments.id, dossierDocumentVersions.documentId))
      .where(inArray(dossierDocumentVersions.id, versionIds)),
    db
      .select({ versionId: dossierSlotAssignments.versionId, slotKey: dossierSlotAssignments.slotKey })
      .from(dossierSlotAssignments)
      .where(and(inArray(dossierSlotAssignments.versionId, versionIds), ne(dossierSlotAssignments.state, "rejected"))),
  ]);
  return rows.map((row) => ({
    ...row,
    slots: slots.filter((s) => s.versionId === row.versionId).map((s) => s.slotKey),
  }));
}

async function sideOf(snapshot: DossierSnapshotRow): Promise<DiffSide> {
  const [findings, versions] = await Promise.all([findingsOf(snapshot.id), snapshotVersions(snapshot.versionIds)]);
  return { findings, versions, scope: parseStoredScope(snapshot.scope) };
}

/** Fingerprints raised in any complete snapshot before `seq` (for "reopened"). */
async function fingerprintsBefore(dossierId: string, seq: number): Promise<Set<string>> {
  const rows = await db
    .select({ fingerprint: dossierFindings.fingerprint })
    .from(dossierFindings)
    .innerJoin(dossierSnapshots, eq(dossierSnapshots.id, dossierFindings.snapshotId))
    .where(and(eq(dossierSnapshots.dossierId, dossierId), eq(dossierSnapshots.status, "complete"), lt(dossierSnapshots.seq, seq)));
  return new Set(rows.map((r) => r.fingerprint));
}

/**
 * Diff between two complete snapshots; defaults to the latest one against
 * the one before it.
 */
export async function loadSnapshotDiff(dossier: DossierRow, options: { from?: string; to?: string } = {}): Promise<SnapshotDiffView> {
  const snapshots = await completeSnapshots(dossier.id);
  const counts = snapshots.length
    ? await db
        .select({ snapshotId: dossierFindings.snapshotId, id: dossierFindings.id })
        .from(dossierFindings)
        .where(inArray(dossierFindings.snapshotId, snapshots.map((s) => s.id)))
    : [];
  const refs: SnapshotRef[] = snapshots.map((s) => ({
    id: s.id,
    seq: s.seq,
    label: s.label,
    createdAt: s.createdAt.toISOString(),
    fileCount: s.versionIds.length,
    findings: counts.filter((c) => c.snapshotId === s.id).length,
  }));
  const to = snapshots.find((s) => s.id === options.to) ?? snapshots.at(-1) ?? null;
  const from =
    snapshots.find((s) => s.id === options.from && to && s.seq < to.seq) ??
    (to ? [...snapshots].reverse().find((s) => s.seq < to.seq) : undefined) ??
    null;
  if (!to || !from) return { snapshots: refs, from: from ? refs.find((r) => r.id === from.id)! : null, to: to ? refs.find((r) => r.id === to.id)! : null, diff: null };

  const [previous, current, earlier] = await Promise.all([sideOf(from), sideOf(to), fingerprintsBefore(dossier.id, from.seq)]);
  // "Reopened" = verified at some point before `from`: raised earlier, absent from `from`.
  const previouslyRaised = new Set(previous.findings.map((f) => f.fingerprint));
  const verifiedEarlier = new Set([...earlier].filter((fp) => !previouslyRaised.has(fp)));
  return {
    snapshots: refs,
    from: refs.find((r) => r.id === from.id)!,
    to: refs.find((r) => r.id === to.id)!,
    diff: diffSnapshots(previous, current, verifiedEarlier),
  };
}

/** Readable, current versions of the working dossier: what the next run would freeze. */
async function workingVersionIds(dossierId: string): Promise<string[]> {
  const [versions, documents] = await Promise.all([
    db
      .select({ id: dossierDocumentVersions.id, documentId: dossierDocumentVersions.documentId })
      .from(dossierDocumentVersions)
      .where(
        and(
          eq(dossierDocumentVersions.dossierId, dossierId),
          eq(dossierDocumentVersions.readState, "ok"),
          isNull(dossierDocumentVersions.deletedAt)
        )
      ),
    db
      .select({ id: dossierDocuments.id, currentVersionId: dossierDocuments.currentVersionId })
      .from(dossierDocuments)
      .where(eq(dossierDocuments.dossierId, dossierId)),
  ]);
  const current = new Map(documents.map((d) => [d.id, d.currentVersionId]));
  return versions.filter((v) => !v.documentId || current.get(v.documentId) === v.id).map((v) => v.id);
}

/** Documents added, revised or removed in the working dossier since `snapshot` was frozen. */
export async function workingChangesSince(dossierId: string, snapshot: Pick<DossierSnapshotRow, "versionIds">): Promise<DocumentChange[]> {
  const working = await workingVersionIds(dossierId);
  const frozen = new Set(snapshot.versionIds);
  if (working.length === frozen.size && working.every((id) => frozen.has(id))) return [];
  const [before, after] = await Promise.all([snapshotVersions(snapshot.versionIds), snapshotVersions(working)]);
  return diffDocuments(before, after);
}

/** The latest complete snapshot and what changed in the documents since; null before the first run. */
export async function workingChangesSinceLatest(
  dossierId: string
): Promise<{ snapshot: { id: string; seq: number; label: string }; documents: DocumentChange[] } | null> {
  const [latest] = await db
    .select()
    .from(dossierSnapshots)
    .where(and(eq(dossierSnapshots.dossierId, dossierId), eq(dossierSnapshots.status, "complete")))
    .orderBy(desc(dossierSnapshots.seq))
    .limit(1);
  if (!latest) return null;
  return { snapshot: { id: latest.id, seq: latest.seq, label: latest.label }, documents: await workingChangesSince(dossierId, latest) };
}
