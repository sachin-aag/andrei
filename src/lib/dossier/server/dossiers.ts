import { createId } from "@paralleldrive/cuid2";
import { and, count, desc, eq, inArray, isNull, or, sql } from "drizzle-orm";
import { db } from "@/db";
import {
  dossierAccess,
  dossierDocumentVersions,
  dossiers,
  reports,
  type DossierRow,
} from "@/db/schema";
import type { WorkspaceUser } from "@/lib/auth/workspace-user";
import { isAdminRole, isReadOnlyRole } from "@/lib/auth/roles";
import { auditActorFromUser, recordAuditEvent } from "@/lib/audit";
import { dossierPermission, type DossierPermission } from "@/lib/dossier/access";
import type { DossierSummaryDto } from "@/lib/dossier/dto";
import { dossierHolderDocumentNo, dossierHolderMetadata } from "@/lib/dossier/holder";

export type DossierAccessOk = {
  ok: true;
  user: WorkspaceUser;
  dossier: DossierRow;
  permission: Exclude<DossierPermission, "none">;
};
export type DossierAccessDenied = { ok: false; status: 401 | 403 | 404; error: string };
export type DossierAccessResult = DossierAccessOk | DossierAccessDenied;

/** Canonical loader for dossier-scoped routes and pages. */
export async function requireDossierAccess(
  dossierId: string,
  user: WorkspaceUser | null,
  need: "view" | "edit" = "view"
): Promise<DossierAccessResult> {
  if (!user) return { ok: false, status: 401, error: "Unauthorized" };
  const [dossier] = await db
    .select()
    .from(dossiers)
    .where(and(eq(dossiers.id, dossierId), isNull(dossiers.deletedAt)))
    .limit(1);
  if (!dossier) return { ok: false, status: 404, error: "Not found" };

  const [grant] = await db
    .select({ role: dossierAccess.role })
    .from(dossierAccess)
    .where(and(eq(dossierAccess.dossierId, dossierId), eq(dossierAccess.userId, user.id)))
    .limit(1);
  const permission = dossierPermission(user, dossier, grant?.role ?? null);
  if (permission === "none") return { ok: false, status: 404, error: "Not found" };
  if (need === "edit" && permission !== "edit") {
    return { ok: false, status: 403, error: "Forbidden" };
  }
  return { ok: true, user, dossier, permission };
}

export function deviceClassOf(dossier: Pick<DossierRow, "scope">): string | null {
  const value = (dossier.scope as { deviceClass?: unknown }).deviceClass;
  return typeof value === "string" && value ? value : null;
}

async function fileCounts(dossierIds: string[]): Promise<Map<string, number>> {
  if (dossierIds.length === 0) return new Map();
  const rows = await db
    .select({ dossierId: dossierDocumentVersions.dossierId, n: count() })
    .from(dossierDocumentVersions)
    .where(
      and(
        inArray(dossierDocumentVersions.dossierId, dossierIds),
        isNull(dossierDocumentVersions.deletedAt)
      )
    )
    .groupBy(dossierDocumentVersions.dossierId);
  return new Map(rows.map((row) => [row.dossierId, Number(row.n)]));
}

export async function listDossiersForUser(
  user: WorkspaceUser,
  usersById: Map<string, { name: string }>
): Promise<DossierSummaryDto[]> {
  const seesAll = isAdminRole(user.role) || isReadOnlyRole(user.role);
  const rows = await db
    .select({ dossier: dossiers, grantRole: dossierAccess.role })
    .from(dossiers)
    .leftJoin(
      dossierAccess,
      and(eq(dossierAccess.dossierId, dossiers.id), eq(dossierAccess.userId, user.id))
    )
    .where(
      and(
        isNull(dossiers.deletedAt),
        seesAll
          ? sql`true`
          : or(eq(dossiers.ownerId, user.id), sql`${dossierAccess.userId} is not null`)
      )
    )
    .orderBy(desc(dossiers.updatedAt));

  const counts = await fileCounts(rows.map((row) => row.dossier.id));
  return rows.flatMap(({ dossier, grantRole }) => {
    const permission = dossierPermission(user, dossier, grantRole);
    if (permission === "none") return [];
    return [
      {
        id: dossier.id,
        name: dossier.name,
        ownerId: dossier.ownerId,
        ownerName: usersById.get(dossier.ownerId)?.name ?? null,
        deviceClass: deviceClassOf(dossier),
        fileCount: counts.get(dossier.id) ?? 0,
        createdAt: dossier.createdAt.toISOString(),
        updatedAt: dossier.updatedAt.toISOString(),
        permission,
      },
    ];
  });
}

/**
 * Creates the dossier and its hidden ingest holder report in one
 * transaction, so a dossier never exists without somewhere to ingest.
 */
export async function createDossier(user: WorkspaceUser, name: string): Promise<DossierRow> {
  const dossierId = createId();
  const holderReportId = createId();
  return db.transaction(async (tx) => {
    await tx.insert(reports).values({
      id: holderReportId,
      documentType: "generic_document",
      documentNo: dossierHolderDocumentNo(dossierId),
      authorId: user.id,
      status: "draft",
      metadata: dossierHolderMetadata(dossierId),
    });
    const [dossier] = await tx
      .insert(dossiers)
      .values({ id: dossierId, ownerId: user.id, name, holderReportId })
      .returning();
    await recordAuditEvent({
      executor: tx,
      actor: auditActorFromUser(user),
      action: "dossier_created",
      entityType: "dossier",
      entityId: dossierId,
      summary: `Dossier created: ${name}`,
      newValue: { name },
    });
    return dossier!;
  });
}

export async function renameDossier(
  user: WorkspaceUser,
  dossier: DossierRow,
  name: string
): Promise<DossierRow> {
  const [updated] = await db
    .update(dossiers)
    .set({ name, updatedAt: new Date() })
    .where(eq(dossiers.id, dossier.id))
    .returning();
  await recordAuditEvent({
    actor: auditActorFromUser(user),
    action: "dossier_updated",
    entityType: "dossier",
    entityId: dossier.id,
    summary: `Dossier renamed: ${dossier.name} → ${name}`,
    oldValue: { name: dossier.name },
    newValue: { name },
  });
  return updated!;
}

/** Soft delete; the holder report is tombstoned with it so ingest rows stay attributable. */
export async function deleteDossier(user: WorkspaceUser, dossier: DossierRow): Promise<void> {
  const now = new Date();
  await db.transaction(async (tx) => {
    await tx.update(dossiers).set({ deletedAt: now }).where(eq(dossiers.id, dossier.id));
    if (dossier.holderReportId) {
      await tx
        .update(reports)
        .set({ deletedAt: now, deletedById: user.id })
        .where(eq(reports.id, dossier.holderReportId));
    }
    await recordAuditEvent({
      executor: tx,
      actor: auditActorFromUser(user),
      action: "dossier_deleted",
      entityType: "dossier",
      entityId: dossier.id,
      summary: `Dossier deleted: ${dossier.name}`,
      oldValue: { name: dossier.name },
    });
  });
}

export async function touchDossier(dossierId: string): Promise<void> {
  await db.update(dossiers).set({ updatedAt: new Date() }).where(eq(dossiers.id, dossierId));
}
