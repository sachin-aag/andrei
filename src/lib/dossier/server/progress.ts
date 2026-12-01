import { and, count, eq, isNull, ne, sql } from "drizzle-orm";
import { db } from "@/db";
import {
  dossierDocumentVersions,
  dossierSlotAssignments,
  type DossierRow,
} from "@/db/schema";

export type OnboardingProgress = {
  scopeConfirmed: boolean;
  fileCount: number;
  unreadCount: number;
  queuedCount: number;
  unclassifiedCount: number;
};

/** Counts for the overview checklist (scope → upload → queue). */
export async function loadOnboardingProgress(dossier: DossierRow): Promise<OnboardingProgress> {
  const live = and(
    eq(dossierDocumentVersions.dossierId, dossier.id),
    isNull(dossierDocumentVersions.deletedAt)
  );
  const [[files], [unread], [queued], [unclassified]] = await Promise.all([
    db.select({ n: count() }).from(dossierDocumentVersions).where(live),
    db
      .select({ n: count() })
      .from(dossierDocumentVersions)
      .where(and(live, sql`${dossierDocumentVersions.readState} in ('unsupported', 'encrypted', 'failed')`)),
    db
      .select({ n: count() })
      .from(dossierSlotAssignments)
      .innerJoin(dossierDocumentVersions, eq(dossierDocumentVersions.id, dossierSlotAssignments.versionId))
      .where(and(live, eq(dossierSlotAssignments.state, "queued"))),
    db
      .select({ n: count() })
      .from(dossierDocumentVersions)
      .where(
        and(
          live,
          eq(dossierDocumentVersions.readState, "ok"),
          sql`not exists (
            select 1 from ${dossierSlotAssignments}
            where ${dossierSlotAssignments.versionId} = ${dossierDocumentVersions.id}
            and ${ne(dossierSlotAssignments.state, "rejected")}
          )`
        )
      ),
  ]);
  return {
    scopeConfirmed: dossier.scopeConfirmedAt != null,
    fileCount: Number(files?.n ?? 0),
    unreadCount: Number(unread?.n ?? 0),
    queuedCount: Number(queued?.n ?? 0),
    unclassifiedCount: Number(unclassified?.n ?? 0),
  };
}
