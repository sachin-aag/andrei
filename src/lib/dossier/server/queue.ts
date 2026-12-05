import { and, asc, eq, inArray, isNull, sql } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import {
  dossierDocuments,
  dossierDocumentVersions,
  dossierQueueItems,
  dossierSlotAssignments,
  dossierSlotStatus,
  type DossierRow,
} from "@/db/schema";
import { auditActorFromUser, recordAuditEvent } from "@/lib/audit";
import type { WorkspaceUser } from "@/lib/auth/workspace-user";
import {
  DOSSIER_SLOTS,
  getSlot,
  isSlotKey,
  slotApplicability,
  slotLabelForScope,
} from "@/lib/dossier/catalogue/slots";
import type {
  DossierAssignmentDto,
  DossierQueueDto,
  DossierQueueFileDto,
  DossierSlotStateDto,
} from "@/lib/dossier/dto";
import { outOfScopeStillApplies } from "@/lib/dossier/classify/pipeline";
import { applicabilityScopeOf, parseStoredScope } from "@/lib/dossier/scope";
import { learnDocNumberPattern } from "@/lib/dossier/server/classify";
import { touchDossier } from "@/lib/dossier/server/dossiers";

export async function loadDossierQueue(dossier: DossierRow): Promise<DossierQueueDto> {
  const scope = parseStoredScope(dossier.scope);
  const applicability = applicabilityScopeOf(scope);

  const [versions, documents, assignments, statuses, openItems, unreadable] = await Promise.all([
    db
      .select()
      .from(dossierDocumentVersions)
      .where(
        and(
          eq(dossierDocumentVersions.dossierId, dossier.id),
          eq(dossierDocumentVersions.readState, "ok"),
          isNull(dossierDocumentVersions.deletedAt)
        )
      )
      .orderBy(asc(dossierDocumentVersions.relativePath)),
    db.select().from(dossierDocuments).where(eq(dossierDocuments.dossierId, dossier.id)),
    db.select().from(dossierSlotAssignments).where(eq(dossierSlotAssignments.dossierId, dossier.id)),
    db.select().from(dossierSlotStatus).where(eq(dossierSlotStatus.dossierId, dossier.id)),
    db
      .select()
      .from(dossierQueueItems)
      .where(and(eq(dossierQueueItems.dossierId, dossier.id), isNull(dossierQueueItems.resolvedAt))),
    db
      .select({ n: sql<number>`count(*)` })
      .from(dossierDocumentVersions)
      .where(
        and(
          eq(dossierDocumentVersions.dossierId, dossier.id),
          sql`${dossierDocumentVersions.readState} <> 'ok'`,
          isNull(dossierDocumentVersions.deletedAt)
        )
      ),
  ]);

  const items = openItems.filter(
    (item) => item.kind !== "out_of_scope" || outOfScopeStillApplies(item.detail, scope.basicUdiDis)
  );
  const docById = new Map(documents.map((doc) => [doc.id, doc]));
  const liveIds = new Set(versions.map((version) => version.id));
  const assignmentsByVersion = new Map<string, typeof assignments>();
  for (const assignment of assignments) {
    if (!liveIds.has(assignment.versionId)) continue;
    assignmentsByVersion.set(assignment.versionId, [...(assignmentsByVersion.get(assignment.versionId) ?? []), assignment]);
  }

  const toDto = (row: (typeof assignments)[number]): DossierAssignmentDto => ({
    id: row.id,
    slotKey: row.slotKey,
    slotLabel: getSlot(row.slotKey) ? slotLabelForScope(getSlot(row.slotKey)!, applicability) : row.slotKey,
    confidence: row.confidence,
    state: row.state,
    method: row.method,
    evidenceQuote: row.evidenceQuote,
    sectionAnchor: row.sectionAnchor,
  });

  const files: DossierQueueFileDto[] = versions.map((version) => {
    const doc = version.documentId ? docById.get(version.documentId) : undefined;
    return {
      versionId: version.id,
      filename: version.filename,
      relativePath: version.relativePath,
      docNumber: doc?.docNumber ?? null,
      title: doc?.title ?? null,
      revision: version.revision,
      issueDate: version.issueDate,
      status: !doc ? "unidentified" : doc.currentVersionId === version.id ? "current" : "superseded",
      assignments: (assignmentsByVersion.get(version.id) ?? [])
        .map(toDto)
        .sort((a, b) => (getSlot(a.slotKey)?.impact ?? 9) - (getSlot(b.slotKey)?.impact ?? 9)),
    };
  });

  const counting = files.filter((file) => file.status !== "superseded");
  const statusBySlot = new Map(statuses.map((status) => [status.slotKey, status]));
  const slots: DossierSlotStateDto[] = [];
  const notApplicableByScope: DossierQueueDto["notApplicableByScope"] = [];
  for (const slot of DOSSIER_SLOTS) {
    const applies = slotApplicability(slot, applicability);
    const filling = counting.flatMap((file) =>
      file.assignments
        .filter((a) => a.slotKey === slot.key && a.state !== "rejected")
        .map((a) => ({ file, assignment: a }))
    );
    if (applies === "not_applicable") {
      notApplicableByScope.push({ key: slot.key, label: slotLabelForScope(slot, applicability) });
      continue;
    }
    if (applies === "if_present" && filling.length === 0) continue;
    const status = statusBySlot.get(slot.key);
    const accepted = filling.filter(({ assignment }) => assignment.state !== "queued");
    const state: DossierSlotStateDto["state"] =
      status?.state === "not_applicable"
        ? "not_applicable"
        : accepted.length > 0
          ? "present"
          : filling.length > 0
            ? "queued"
            : status?.state === "missing"
              ? "missing_confirmed"
              : "missing";
    slots.push({
      key: slot.key,
      label: slotLabelForScope(slot, applicability),
      group: slot.group,
      impact: slot.impact,
      applicability: applies,
      state,
      reason: status?.reason || null,
      files: filling.map(({ file, assignment }) => ({
        versionId: file.versionId,
        filename: file.filename,
        sectionAnchor: assignment.sectionAnchor,
      })),
    });
  }
  slots.sort((a, b) => a.impact - b.impact);

  const filenameById = new Map(versions.map((v) => [v.id, v]));
  return {
    summary: {
      files: counting.length,
      autoAcceptedFiles: counting.filter(
        (file) => file.assignments.length > 0 && file.assignments.every((a) => a.state !== "queued")
      ).length,
      // Files, like the other counts: sorted + to confirm + unclassified = files.
      toConfirm: counting.filter((file) => file.assignments.some((a) => a.state === "queued")).length,
      unreadable: Number(unreadable[0]?.n ?? 0),
      unclassified: counting.filter((file) => file.assignments.every((a) => a.state === "rejected")).length,
      openConflicts: items.length,
      scopeConfirmed: dossier.scopeConfirmedAt != null,
      deviceClass: scope.deviceClass,
    },
    conflicts: items.map((item) => ({
      key: item.key,
      kind: item.kind,
      docNumber: item.docNumber,
      detail: item.detail,
      versions: item.versionIds.flatMap((id) => {
        const version = filenameById.get(id);
        return version ? [{ id, filename: version.filename, revision: version.revision }] : [];
      }),
    })),
    files,
    slots,
    notApplicableByScope,
  };
}

export const queueActionSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("confirm"), assignmentIds: z.array(z.string().min(1)).min(1).max(1000) }),
  z.object({ action: z.literal("reject"), assignmentId: z.string().min(1) }),
  z.object({ action: z.literal("move"), assignmentId: z.string().min(1), slotKey: z.string().min(1) }),
  z.object({ action: z.literal("assign"), versionId: z.string().min(1), slotKey: z.string().min(1) }),
  z.object({ action: z.literal("set_section"), assignmentId: z.string().min(1), sectionAnchor: z.string().trim().max(200) }),
  z.object({
    action: z.literal("resolve"),
    itemKey: z.string().min(1),
    resolution: z.enum(["acknowledged", "pick_current"]),
    versionId: z.string().min(1).optional(),
    note: z.string().max(500).optional(),
  }),
  z.object({
    action: z.literal("slot_status"),
    slotKey: z.string().min(1),
    state: z.enum(["missing", "not_applicable", "clear"]),
    reason: z.string().max(1000).default(""),
  }),
]);
export type QueueAction = z.infer<typeof queueActionSchema>;

export type QueueActionResult = { ok: true } | { ok: false; status: 400 | 404; error: string };

async function loadAssignment(dossierId: string, assignmentId: string) {
  const [row] = await db
    .select()
    .from(dossierSlotAssignments)
    .where(and(eq(dossierSlotAssignments.id, assignmentId), eq(dossierSlotAssignments.dossierId, dossierId)))
    .limit(1);
  return row ?? null;
}

async function insertUserAssignment(dossierId: string, versionId: string, slotKey: string, userId: string) {
  const confirmed = { state: "confirmed" as const, confirmedBy: userId, confirmedAt: new Date() };
  // Whole-file assignment (no section anchor); the unique index is an
  // expression (coalesce on the anchor), so update-or-insert by hand.
  const [existing] = await db
    .select({ id: dossierSlotAssignments.id })
    .from(dossierSlotAssignments)
    .where(
      and(
        eq(dossierSlotAssignments.versionId, versionId),
        eq(dossierSlotAssignments.slotKey, slotKey),
        isNull(dossierSlotAssignments.sectionAnchor)
      )
    )
    .limit(1);
  if (existing) {
    await db.update(dossierSlotAssignments).set(confirmed).where(eq(dossierSlotAssignments.id, existing.id));
    return;
  }
  await db.insert(dossierSlotAssignments).values({
    dossierId,
    versionId,
    slotKey,
    confidence: 1,
    method: "user",
    evidenceQuote: "",
    ...confirmed,
  });
}

/** One confirmation-queue decision. Every decision is audited. */
export async function applyQueueAction(input: {
  user: WorkspaceUser;
  dossier: DossierRow;
  action: QueueAction;
}): Promise<QueueActionResult> {
  const { user, dossier, action } = input;
  const now = new Date();
  let summary = "";

  switch (action.action) {
    case "confirm": {
      const rows = await db
        .update(dossierSlotAssignments)
        .set({ state: "confirmed", confirmedBy: user.id, confirmedAt: now })
        .where(
          and(
            eq(dossierSlotAssignments.dossierId, dossier.id),
            inArray(dossierSlotAssignments.id, action.assignmentIds),
            inArray(dossierSlotAssignments.state, ["queued", "auto_accepted"])
          )
        )
        .returning({ versionId: dossierSlotAssignments.versionId, slotKey: dossierSlotAssignments.slotKey });
      for (const row of rows) await learnDocNumberPattern({ dossierId: dossier.id, ...row });
      summary = `Confirmed ${rows.length} slot assignment${rows.length === 1 ? "" : "s"}`;
      break;
    }
    case "reject": {
      const row = await loadAssignment(dossier.id, action.assignmentId);
      if (!row) return { ok: false, status: 404, error: "Assignment not found" };
      await db
        .update(dossierSlotAssignments)
        .set({ state: "rejected", confirmedBy: user.id, confirmedAt: now })
        .where(eq(dossierSlotAssignments.id, row.id));
      summary = `Rejected ${row.slotKey} for a file`;
      break;
    }
    case "move": {
      if (!isSlotKey(action.slotKey)) return { ok: false, status: 400, error: "Unknown slot" };
      const row = await loadAssignment(dossier.id, action.assignmentId);
      if (!row) return { ok: false, status: 404, error: "Assignment not found" };
      await db
        .update(dossierSlotAssignments)
        .set({ state: "rejected", confirmedBy: user.id, confirmedAt: now })
        .where(eq(dossierSlotAssignments.id, row.id));
      await insertUserAssignment(dossier.id, row.versionId, action.slotKey, user.id);
      await learnDocNumberPattern({ dossierId: dossier.id, versionId: row.versionId, slotKey: action.slotKey });
      summary = `Moved a file from ${row.slotKey} to ${action.slotKey}`;
      break;
    }
    case "assign": {
      if (!isSlotKey(action.slotKey)) return { ok: false, status: 400, error: "Unknown slot" };
      const [version] = await db
        .select({ id: dossierDocumentVersions.id })
        .from(dossierDocumentVersions)
        .where(and(eq(dossierDocumentVersions.id, action.versionId), eq(dossierDocumentVersions.dossierId, dossier.id)))
        .limit(1);
      if (!version) return { ok: false, status: 404, error: "File not found" };
      await insertUserAssignment(dossier.id, version.id, action.slotKey, user.id);
      await learnDocNumberPattern({ dossierId: dossier.id, versionId: version.id, slotKey: action.slotKey });
      summary = `Assigned a file to ${action.slotKey}`;
      break;
    }
    case "set_section": {
      const row = await loadAssignment(dossier.id, action.assignmentId);
      if (!row) return { ok: false, status: 404, error: "Assignment not found" };
      try {
        // A person editing the section is also confirming the assignment.
        await db
          .update(dossierSlotAssignments)
          .set({ sectionAnchor: action.sectionAnchor || null, state: "confirmed", confirmedBy: user.id, confirmedAt: now })
          .where(eq(dossierSlotAssignments.id, row.id));
      } catch (error) {
        const pgError = error as { code?: string; cause?: { code?: string } };
        if (pgError.code === "23505" || pgError.cause?.code === "23505") {
          return { ok: false, status: 400, error: "This file is already in that slot for that section" };
        }
        throw error;
      }
      summary = `Set section of ${row.slotKey} to "${action.sectionAnchor || "whole document"}"`;
      break;
    }
    case "resolve": {
      const [item] = await db
        .select()
        .from(dossierQueueItems)
        .where(and(eq(dossierQueueItems.dossierId, dossier.id), eq(dossierQueueItems.key, action.itemKey)))
        .limit(1);
      if (!item) return { ok: false, status: 404, error: "Queue item not found" };
      if (action.resolution === "pick_current") {
        if (!action.versionId || !item.versionIds.includes(action.versionId)) {
          return { ok: false, status: 400, error: "Pick one of the item's files" };
        }
        const [version] = await db
          .select({ documentId: dossierDocumentVersions.documentId })
          .from(dossierDocumentVersions)
          .where(eq(dossierDocumentVersions.id, action.versionId))
          .limit(1);
        if (version?.documentId) {
          await db
            .update(dossierDocuments)
            .set({ currentVersionId: action.versionId, currentPinned: true, updatedAt: now })
            .where(eq(dossierDocuments.id, version.documentId));
        }
      }
      await db
        .update(dossierQueueItems)
        .set({
          resolution: action.resolution,
          resolutionNote: action.note ?? null,
          resolvedBy: user.id,
          resolvedAt: now,
          updatedAt: now,
        })
        .where(eq(dossierQueueItems.id, item.id));
      summary = `Resolved queue item ${item.kind}${item.docNumber ? ` (${item.docNumber})` : ""}: ${action.resolution}`;
      break;
    }
    case "slot_status": {
      if (!isSlotKey(action.slotKey)) return { ok: false, status: 400, error: "Unknown slot" };
      if (action.state === "clear") {
        await db
          .delete(dossierSlotStatus)
          .where(and(eq(dossierSlotStatus.dossierId, dossier.id), eq(dossierSlotStatus.slotKey, action.slotKey)));
      } else {
        const reason = action.reason.trim();
        // mdc common issue: N/A points not justified.
        if (action.state === "not_applicable" && reason.length < 5) {
          return { ok: false, status: 400, error: "Give a reason (at least a few words) for marking the slot not applicable" };
        }
        await db
          .insert(dossierSlotStatus)
          .values({ dossierId: dossier.id, slotKey: action.slotKey, state: action.state, reason, setBy: user.id, setAt: now })
          .onConflictDoUpdate({
            target: [dossierSlotStatus.dossierId, dossierSlotStatus.slotKey],
            set: { state: action.state, reason, setBy: user.id, setAt: now },
          });
      }
      await recordAuditEvent({
        actor: auditActorFromUser(user),
        action: "dossier_slot_status_changed",
        entityType: "dossier",
        entityId: dossier.id,
        summary: `Slot ${action.slotKey}: ${action.state}${action.reason ? ` (${action.reason.trim()})` : ""}`,
        newValue: { slotKey: action.slotKey, state: action.state, reason: action.reason.trim() },
      });
      await touchDossier(dossier.id);
      return { ok: true };
    }
  }

  await recordAuditEvent({
    actor: auditActorFromUser(user),
    action: "dossier_classification_changed",
    entityType: "dossier",
    entityId: dossier.id,
    summary,
    newValue: action,
  });
  await touchDossier(dossier.id);
  return { ok: true };
}
