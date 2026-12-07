import { sql } from "drizzle-orm";
import {
  boolean,
  date,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  primaryKey,
  real,
  text,
  timestamp,
  uniqueIndex,
  type AnyPgColumn,
} from "drizzle-orm/pg-core";
import { createId } from "@paralleldrive/cuid2";
import { attachmentAssets, reports } from "./index";

/**
 * Dossier gap checker (docs/dossier-gap-checker-plan.md). A dossier is a
 * folder tree of controlled documents; each logical document has file
 * versions. Ingest runs through one hidden holder report per dossier
 * (`holderReportId`), the same way the vault anchors ingest.
 */

export const dossierAccessRoleEnum = pgEnum("dossier_access_role", ["editor", "viewer"]);

export const dossierReadStateEnum = pgEnum("dossier_read_state", [
  "pending",
  "ok",
  "unsupported",
  "encrypted",
  "failed",
]);

export const dossierAssignmentMethodEnum = pgEnum("dossier_assignment_method", [
  "rule",
  "llm",
  "user",
]);

export const dossierAssignmentStateEnum = pgEnum("dossier_assignment_state", [
  "auto_accepted",
  "queued",
  "confirmed",
  "rejected",
]);

export const dossierSlotStateEnum = pgEnum("dossier_slot_state", [
  "missing",
  "not_applicable",
]);

/** Scope form values (reference values for the checks). Validated by zod at write time. */
export type DossierScopeFields = Record<string, unknown>;

export const dossiers = pgTable(
  "dossiers",
  {
    id: text("id").primaryKey().$defaultFn(() => createId()),
    ownerId: text("owner_id").notNull(),
    name: text("name").notNull(),
    regime: text("regime").notNull().default("ivdr"),
    /** Hidden report anchoring ingest FKs (document_pages, chunks, …). */
    holderReportId: text("holder_report_id").references(() => reports.id, {
      onDelete: "set null",
    }),
    scope: jsonb("scope").$type<DossierScopeFields>().notNull().default({}),
    scopeConfirmedBy: text("scope_confirmed_by"),
    scopeConfirmedAt: timestamp("scope_confirmed_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
  },
  (t) => ({
    ownerIdx: index("dossiers_owner_idx").on(t.ownerId, t.deletedAt),
  })
);

export const dossierAccess = pgTable(
  "dossier_access",
  {
    dossierId: text("dossier_id")
      .notNull()
      .references(() => dossiers.id, { onDelete: "cascade" }),
    userId: text("user_id").notNull(),
    role: dossierAccessRoleEnum("role").notNull().default("viewer"),
    grantedBy: text("granted_by").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => ({
    pk: primaryKey({ columns: [t.dossierId, t.userId] }),
    userIdx: index("dossier_access_user_idx").on(t.userId),
  })
);

export const dossierFolders = pgTable(
  "dossier_folders",
  {
    id: text("id").primaryKey().$defaultFn(() => createId()),
    dossierId: text("dossier_id")
      .notNull()
      .references(() => dossiers.id, { onDelete: "cascade" }),
    parentId: text("parent_id").references((): AnyPgColumn => dossierFolders.id, {
      onDelete: "cascade",
    }),
    name: text("name").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => ({
    siblingUnique: uniqueIndex("dossier_folders_sibling_unique").on(
      t.dossierId,
      sql`coalesce(${t.parentId}, '')`,
      t.name
    ),
  })
);

export const dossierDocuments = pgTable(
  "dossier_documents",
  {
    id: text("id").primaryKey().$defaultFn(() => createId()),
    dossierId: text("dossier_id")
      .notNull()
      .references(() => dossiers.id, { onDelete: "cascade" }),
    /** Controlled document number (e.g. ND-LB-201); null until identified. */
    docNumber: text("doc_number"),
    title: text("title").notNull().default(""),
    /** Basic UDI-DIs / UDI-DIs the document covers (families, R3). */
    deviceScope: jsonb("device_scope").$type<string[]>().notNull().default([]),
    currentVersionId: text("current_version_id"),
    /** A person picked the current version; re-classification keeps it. */
    currentPinned: boolean("current_pinned").notNull().default(false),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => ({
    docNumberUnique: uniqueIndex("dossier_documents_doc_number_unique")
      .on(t.dossierId, t.docNumber)
      .where(sql`${t.docNumber} IS NOT NULL`),
  })
);

/** Doc-control values read from one file, with any filename/header/index conflicts. */
export type DossierDocControl = {
  sources?: Record<string, { docNumber?: string | null; revision?: string | null; issueDate?: string | null }>;
  conflicts?: { field: string; values: Record<string, string> }[];
  trackedChanges?: boolean;
};

export const dossierDocumentVersions = pgTable(
  "dossier_document_versions",
  {
    id: text("id").primaryKey().$defaultFn(() => createId()),
    dossierId: text("dossier_id")
      .notNull()
      .references(() => dossiers.id, { onDelete: "cascade" }),
    documentId: text("document_id").references(() => dossierDocuments.id, {
      onDelete: "set null",
    }),
    assetId: text("asset_id").references(() => attachmentAssets.id, {
      onDelete: "set null",
    }),
    folderId: text("folder_id").references(() => dossierFolders.id, {
      onDelete: "set null",
    }),
    /** Path inside the upload ("v1 – original dossier/07_IFU.docx"). */
    relativePath: text("relative_path").notNull(),
    /** Other paths of byte-identical uploads collapsed into this version. */
    extraPaths: text("extra_paths").array().notNull().default(sql`'{}'::text[]`),
    filename: text("filename").notNull(),
    mimeType: text("mime_type").notNull(),
    sizeBytes: integer("size_bytes").notNull().default(0),
    sha256: text("sha256").notNull().default(""),
    revision: text("revision"),
    issueDate: date("issue_date", { mode: "string" }),
    docStatus: text("doc_status"),
    approver: text("approver"),
    docControl: jsonb("doc_control").$type<DossierDocControl>().notNull().default({}),
    readState: dossierReadStateEnum("read_state").notNull().default("pending"),
    readError: text("read_error"),
    uploadedBy: text("uploaded_by").notNull(),
    uploadedAt: timestamp("uploaded_at", { withTimezone: true }).notNull().defaultNow(),
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
  },
  (t) => ({
    dossierIdx: index("dossier_document_versions_dossier_idx").on(t.dossierId, t.deletedAt),
    documentIdx: index("dossier_document_versions_document_idx").on(t.documentId),
    assetIdx: index("dossier_document_versions_asset_idx").on(t.assetId),
    shaIdx: index("dossier_document_versions_sha_idx").on(t.dossierId, t.sha256),
  })
);

export const dossierSlotAssignments = pgTable(
  "dossier_slot_assignments",
  {
    id: text("id").primaryKey().$defaultFn(() => createId()),
    dossierId: text("dossier_id")
      .notNull()
      .references(() => dossiers.id, { onDelete: "cascade" }),
    versionId: text("version_id")
      .notNull()
      .references(() => dossierDocumentVersions.id, { onDelete: "cascade" }),
    slotKey: text("slot_key").notNull(),
    /** Section heading the slot is filled by; null = the whole file. */
    sectionAnchor: text("section_anchor"),
    confidence: real("confidence").notNull().default(0),
    method: dossierAssignmentMethodEnum("method").notNull(),
    evidenceQuote: text("evidence_quote").notNull().default(""),
    state: dossierAssignmentStateEnum("state").notNull(),
    confirmedBy: text("confirmed_by"),
    confirmedAt: timestamp("confirmed_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => ({
    versionSlotUnique: uniqueIndex("dossier_slot_assignments_version_slot_unique").on(
      t.versionId,
      t.slotKey,
      sql`coalesce(${t.sectionAnchor}, '')`
    ),
    dossierSlotIdx: index("dossier_slot_assignments_dossier_slot_idx").on(t.dossierId, t.slotKey),
  })
);

export const dossierSlotStatus = pgTable(
  "dossier_slot_status",
  {
    dossierId: text("dossier_id")
      .notNull()
      .references(() => dossiers.id, { onDelete: "cascade" }),
    slotKey: text("slot_key").notNull(),
    state: dossierSlotStateEnum("state").notNull(),
    /** Required for not_applicable (mdc: unjustified N/A is a common issue). */
    reason: text("reason").notNull().default(""),
    setBy: text("set_by").notNull(),
    setAt: timestamp("set_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => ({
    pk: primaryKey({ columns: [t.dossierId, t.slotKey] }),
  })
);

/** Doc-number patterns learned from confirmations, within this dossier only. */
export const dossierDocNumberPatterns = pgTable(
  "dossier_doc_number_patterns",
  {
    id: text("id").primaryKey().$defaultFn(() => createId()),
    dossierId: text("dossier_id")
      .notNull()
      .references(() => dossiers.id, { onDelete: "cascade" }),
    pattern: text("pattern").notNull(),
    slotKey: text("slot_key").notNull(),
    learnedFromVersionId: text("learned_from_version_id"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => ({
    patternUnique: uniqueIndex("dossier_doc_number_patterns_unique").on(
      t.dossierId,
      t.pattern,
      t.slotKey
    ),
  })
);

/**
 * Confirmation-queue conflicts from the last classification run (revision
 * vs index, near-duplicates, out-of-scope, …) and how a person resolved
 * them. Keyed so a resolution survives re-classification.
 */
export const dossierQueueItems = pgTable(
  "dossier_queue_items",
  {
    id: text("id").primaryKey().$defaultFn(() => createId()),
    dossierId: text("dossier_id")
      .notNull()
      .references(() => dossiers.id, { onDelete: "cascade" }),
    key: text("key").notNull(),
    kind: text("kind").notNull(),
    docNumber: text("doc_number"),
    versionIds: text("version_ids").array().notNull().default(sql`'{}'::text[]`),
    detail: text("detail").notNull().default(""),
    resolution: text("resolution"),
    resolutionNote: text("resolution_note"),
    resolvedBy: text("resolved_by"),
    resolvedAt: timestamp("resolved_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => ({
    keyUnique: uniqueIndex("dossier_queue_items_key_unique").on(t.dossierId, t.key),
  })
);

export const dossierSnapshotStatusEnum = pgEnum("dossier_snapshot_status", ["running", "complete", "failed"]);

export const dossierFindingStateEnum = pgEnum("dossier_finding_state", [
  "open",
  "confirmed",
  "rejected",
  "accepted_risk",
]);

/**
 * Frozen view of a dossier: which file version of each document, the
 * scope, and the versions of rules / catalogue / prompts / model the
 * findings were produced with. Immutable once complete.
 */
export const dossierSnapshots = pgTable(
  "dossier_snapshots",
  {
    id: text("id").primaryKey().$defaultFn(() => createId()),
    dossierId: text("dossier_id")
      .notNull()
      .references(() => dossiers.id, { onDelete: "cascade" }),
    seq: integer("seq").notNull(),
    label: text("label").notNull(),
    status: dossierSnapshotStatusEnum("status").notNull().default("running"),
    error: text("error"),
    versionIds: text("version_ids").array().notNull().default(sql`'{}'::text[]`),
    scope: jsonb("scope").$type<DossierScopeFields>().notNull().default({}),
    ruleSetVersion: text("rule_set_version").notNull(),
    catalogueVersion: text("catalogue_version").notNull(),
    promptVersions: jsonb("prompt_versions").$type<Record<string, string>>().notNull().default({}),
    modelId: text("model_id"),
    /** Per check: findings count, skipped reason or error. */
    checkRuns: jsonb("check_runs")
      .$type<{ checkId: string; findings: number; skipped: string | null; error: string | null }[]>()
      .notNull()
      .default([]),
    createdBy: text("created_by").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    completedAt: timestamp("completed_at", { withTimezone: true }),
  },
  (t) => ({
    seqUnique: uniqueIndex("dossier_snapshots_seq_unique").on(t.dossierId, t.seq),
  })
);

export type DossierCitation = {
  versionId: string;
  docNumber: string | null;
  filename: string;
  section: string | null;
  quote: string;
  value?: string;
  role: "deviation" | "reference" | "context";
};

export type DossierFindingResolution = {
  choice: string;
  label: string;
  action: "edit" | "record";
  byId: string;
  byName: string;
  at: string;
};

export const dossierFindings = pgTable(
  "dossier_findings",
  {
    id: text("id").primaryKey().$defaultFn(() => createId()),
    snapshotId: text("snapshot_id")
      .notNull()
      .references(() => dossierSnapshots.id, { onDelete: "cascade" }),
    dossierId: text("dossier_id")
      .notNull()
      .references(() => dossiers.id, { onDelete: "cascade" }),
    checkId: text("check_id").notNull(),
    fingerprint: text("fingerprint").notNull(),
    severity: text("severity").notNull(),
    kind: text("kind").notNull(),
    method: text("method").notNull(),
    needsExpert: boolean("needs_expert").notNull().default(false),
    fieldType: text("field_type").notNull(),
    subjectKey: text("subject_key").notNull(),
    title: text("title").notNull(),
    message: text("message").notNull(),
    referenceValue: text("reference_value"),
    citations: jsonb("citations").$type<DossierCitation[]>().notNull().default([]),
    docNumbers: text("doc_numbers").array().notNull().default(sql`'{}'::text[]`),
    catalogueRefs: text("catalogue_refs").array().notNull().default(sql`'{}'::text[]`),
    /** Markets the finding applies to ("eu", "us"); empty on findings from before plan 2 (EU). */
    markets: text("markets").array().notNull().default(sql`'{}'::text[]`),
    state: dossierFindingStateEnum("state").notNull().default("open"),
    reviewerId: text("reviewer_id"),
    reviewerName: text("reviewer_name"),
    reviewNote: text("review_note"),
    reviewedAt: timestamp("reviewed_at", { withTimezone: true }),
    /** Which side the reviewer took (patch/choices.ts), carried across snapshots like the review. */
    resolution: jsonb("resolution").$type<DossierFindingResolution>(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => ({
    fingerprintUnique: uniqueIndex("dossier_findings_fingerprint_unique").on(t.snapshotId, t.fingerprint),
    byDossier: index("dossier_findings_dossier_idx").on(t.dossierId, t.checkId),
  })
);

/**
 * "Reviewed" attestation on a frozen snapshot: who, when, re-authenticated
 * with their password, and a hash of what they attested (the snapshot's
 * files and every finding's review state).
 */
export const dossierAttestations = pgTable(
  "dossier_attestations",
  {
    id: text("id").primaryKey().$defaultFn(() => createId()),
    dossierId: text("dossier_id")
      .notNull()
      .references(() => dossiers.id, { onDelete: "cascade" }),
    snapshotId: text("snapshot_id")
      .notNull()
      .references(() => dossierSnapshots.id, { onDelete: "cascade" }),
    signerId: text("signer_id").notNull(),
    signerName: text("signer_name").notNull(),
    meaning: text("meaning").notNull().default("reviewed"),
    statement: text("statement").notNull(),
    contentHash: text("content_hash").notNull(),
    findingCounts: jsonb("finding_counts").$type<Record<string, number>>().notNull().default({}),
    authMethod: text("auth_method").notNull().default("password"),
    auditEventId: text("audit_event_id").notNull(),
    signedAt: timestamp("signed_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => ({
    bySnapshot: index("dossier_attestations_snapshot_idx").on(t.snapshotId),
  })
);

/**
 * A drafted fix the reviewer applied to the working copy of one document
 * version. Several fixes on one document combine into one tracked-change
 * DOCX, downloaded from the Viewer. A fix stays tied to the version it was
 * drafted on; after a new revision it is shown as outdated, never re-applied.
 */
export const dossierStagedFixes = pgTable(
  "dossier_staged_fixes",
  {
    id: text("id").primaryKey().$defaultFn(() => createId()),
    dossierId: text("dossier_id")
      .notNull()
      .references(() => dossiers.id, { onDelete: "cascade" }),
    findingId: text("finding_id")
      .notNull()
      .references(() => dossierFindings.id, { onDelete: "cascade" }),
    fingerprint: text("fingerprint").notNull(),
    checkId: text("check_id").notNull(),
    title: text("title").notNull(),
    versionId: text("version_id")
      .notNull()
      .references(() => dossierDocumentVersions.id, { onDelete: "cascade" }),
    method: text("method").notNull(),
    /** Edits against the document text with the fixes staged before this one applied. */
    edits: jsonb("edits").$type<StagedFixEdit[]>().notNull(),
    references: jsonb("references").$type<string[]>().notNull().default([]),
    createdBy: text("created_by").notNull(),
    createdByName: text("created_by_name").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => ({
    byVersion: index("dossier_staged_fixes_version_idx").on(t.versionId),
    /** One fix per finding and document: a choice may change several documents. */
    oneByFindingAndVersion: uniqueIndex("dossier_staged_fixes_finding_version_unique").on(t.findingId, t.versionId),
  })
);

export type StagedFixEdit =
  | { kind: "replace"; paragraph: number; find: string; replace: string; reason: string }
  | { kind: "delete_row"; paragraph: number; reason: string };
export type DossierStagedFixRow = typeof dossierStagedFixes.$inferSelect;

/** LLM extraction / judgement outputs, keyed by family + prompt version + model + passage hash. */
export const dossierLlmCache = pgTable("dossier_llm_cache", {
  key: text("key").primaryKey(),
  family: text("family").notNull(),
  promptVersion: text("prompt_version").notNull(),
  modelId: text("model_id").notNull(),
  output: jsonb("output").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export type DossierRow = typeof dossiers.$inferSelect;
export type DossierQueueItemRow = typeof dossierQueueItems.$inferSelect;
export type DossierSnapshotRow = typeof dossierSnapshots.$inferSelect;
export type DossierFindingRow = typeof dossierFindings.$inferSelect;
export type DossierAttestationRow = typeof dossierAttestations.$inferSelect;
export type DossierDocumentRow = typeof dossierDocuments.$inferSelect;
export type DossierDocumentVersionRow = typeof dossierDocumentVersions.$inferSelect;
export type DossierSlotAssignmentRow = typeof dossierSlotAssignments.$inferSelect;
export type DossierSlotStatusRow = typeof dossierSlotStatus.$inferSelect;
export type DossierReadState = (typeof dossierReadStateEnum.enumValues)[number];
export type DossierAssignmentState = (typeof dossierAssignmentStateEnum.enumValues)[number];
export type DossierAssignmentMethod = (typeof dossierAssignmentMethodEnum.enumValues)[number];
export type DossierAccessRole = (typeof dossierAccessRoleEnum.enumValues)[number];
