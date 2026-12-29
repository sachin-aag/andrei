import { sql } from "drizzle-orm";
import {
  pgTable,
  text,
  timestamp,
  jsonb,
  pgEnum,
  boolean,
  integer,
  bigint,
  real,
  uniqueIndex,
  index,
  primaryKey,
  customType,
  vector,
  type AnyPgColumn,
} from "drizzle-orm/pg-core";
import { relations } from "drizzle-orm";
import { createId } from "@paralleldrive/cuid2";

/** Postgres bytea column mapped to Node.js Buffer. */
export const bytea = customType<{ data: Buffer; driverData: string }>({
  dataType() {
    return "bytea";
  },
  toDriver(value: Buffer): string {
    return `\\x${value.toString("hex")}`;
  },
  fromDriver(value: unknown): Buffer {
    if (Buffer.isBuffer(value)) return value;
    if (typeof value === "string") {
      const hex = value.startsWith("\\x") ? value.slice(2) : value;
      return Buffer.from(hex, "hex");
    }
    throw new Error("Unexpected bytea value from driver");
  },
});

export const DOCX_MIME_TYPE =
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document";

export const reportStatusEnum = pgEnum("report_status", [
  "draft",
  "submitted",
  "in_review",
  "feedback",
  "approved",
]);

export const documentTypeEnum = pgEnum("document_type", [
  "investigation_report",
  "design_verification",
  "mechanical_design_verification",
  "generic_document",
  "quality_risk_assessment",
  "equipment_lifecycle_report",
  "failure_investigation_report",
  "vendor_qualification",
  "qualification_summary_report",
  "cleaning_verification_protocol",
  "biocompatibility_assessment",
]);

/**
 * Section keys are free text validated by the document-type registry.
 * Kept as a const for investigation_report so existing typed code compiles
 * during the multi-type transition; new document types add their own keys.
 */
export const INVESTIGATION_SECTION_TYPES = [
  "define",
  "measure",
  "analyze",
  "improve",
  "control",
  "conclusion",
  "documents_reviewed",
  "attachments",
  "signature_approvals",
] as const;

/** @deprecated Prefer registry validation; retained for investigation typed editors. */
export const sectionTypeEnum = {
  enumValues: INVESTIGATION_SECTION_TYPES,
} as const;

export const criterionStatusEnum = pgEnum("criterion_status", [
  "met",
  "partially_met",
  "not_met",
  "not_evaluated",
]);

export const commentStatusEnum = pgEnum("comment_status", [
  "open",
  "resolved",
  "dismissed",
]);

/**
 * Discriminator for who/what created the comment. Reserved AI values land
 * here as the suggestion catalog grows (grammar, tone, removal, redraft) so
 * the schema does not need another migration per type.
 */
export const commentKindEnum = pgEnum("comment_kind", [
  "human",
  "word_import",
  "ai_fix",
  "ai_grammar",
  "ai_tone",
  "ai_removal",
  "ai_redraft",
]);

export const chatMessageRoleEnum = pgEnum("chat_message_role", [
  "user",
  "assistant",
]);

/** In-flight assistant generation for a chat session (survives tab close). */
export const chatAssistantTurnStatusEnum = pgEnum(
  "chat_assistant_turn_status",
  ["idle", "running", "cancel_requested"]
);

export const userRoleEnum = pgEnum("user_role", [
  "engineer",
  "manager",
  "admin",
  "qa",
]);

export const accountTierEnum = pgEnum("account_tier", [
  "standard",
  "free",
]);

export const signupRequestStatusEnum = pgEnum("signup_request_status", [
  "pending_verification",
  "verified",
  "expired",
]);

/** First-login product tour. `not_started` / `in_progress` show until completed or dismissed. */
export const productTourStatusEnum = pgEnum("product_tour_status", [
  "not_started",
  "in_progress",
  "completed",
  "dismissed",
]);

export const auditActionEnum = pgEnum("audit_action", [
  "report_created",
  "report_updated",
  "report_deleted",
  "report_submitted",
  "report_approved",
  "report_feedback",
  "section_updated",
  "comment_created",
  "comment_updated",
  "comment_status_changed",
  "comment_deleted",
  "suggestion_generated",
  "suggestion_applied",
  "suggestion_operation_applied",
  "evaluation_run",
  "evaluation_bypassed",
  "signature_submission",
  "signature_approval",
  "signature_rejection",
  "user_created",
  "user_updated",
  "user_password_reset",
  "policy_updated",
  "auth_password_changed",
  "auth_password_reset",
  // Historical Improve AI values — keep so existing audit_events rows stay valid.
  "improve_ai_session_created",
  "improve_ai_session_completed",
  "improve_ai_response_updated",
  "report_purged",
  "user_deactivated",
  "user_reactivated",
  "user_unlocked",
  "attachment_uploaded",
  "attachment_deleted",
  "attachment_reprocessed",
  "worksheet_updated",
  "analysis_created",
  "analysis_updated",
  "analysis_deleted",
  "claim_verified",
  "claim_unsupported",
  "review_check_run",
  "review_finding_verified",
  "stated_fact_added",
  "stated_fact_deleted",
  "dossier_created",
  "dossier_updated",
  "dossier_deleted",
  "dossier_scope_updated",
  "dossier_file_added",
  "dossier_classification_changed",
  "dossier_slot_status_changed",
  "dossier_snapshot_frozen",
  "dossier_finding_reviewed",
  "dossier_snapshot_attested",
  "dossier_report_exported",
  "dossier_patch_generated",
  "dossier_fix_staged",
  "dossier_fix_removed",
  "dossier_finding_resolved",
]);

export const auditEntityEnum = pgEnum("audit_entity", [
  "report",
  "section",
  "comment",
  "suggestion",
  "evaluation",
  "signature",
  "user",
  "policy",
  "auth",
  // Historical Improve AI entity — keep so existing audit_events rows stay valid.
  "improve_ai",
  "attachment",
  "analytics",
  "review",
  "stated_fact",
  "dossier",
]);

export const attachmentProcessingStatusEnum = pgEnum(
  "attachment_processing_status",
  ["uploading", "validating", "queued", "processing", "ready", "failed"]
);

export const attachmentIngestRunStatusEnum = pgEnum(
  "attachment_ingest_run_status",
  ["pending", "running", "ready", "failed", "superseded", "cancelled"]
);

export const documentIngestBatchStatusEnum = pgEnum(
  "document_ingest_batch_status",
  ["pending", "running", "ready", "failed", "skipped"]
);

export const documentChunkSourceKindEnum = pgEnum(
  "document_chunk_source_kind",
  ["quote", "visual_interpretation"]
);

export const storageOutboxStatusEnum = pgEnum("storage_outbox_status", [
  "pending",
  "processing",
  "done",
  "failed",
]);

export const signatureMeaningEnum = pgEnum("signature_meaning", [
  "submission",
  "approval",
  "rejection",
]);

export const workspaceUsers = pgTable(
  "workspace_users",
  {
    id: text("id").primaryKey(),
    name: text("name").notNull(),
    email: text("email").notNull(),
    role: userRoleEnum("role").notNull().default("engineer"),
    title: text("title").notNull().default("Engineer"),
    /** Nullable — null means magic-link-only user. Format: hex_salt.hex_hash (scrypt). */
    passwordHash: text("password_hash"),
    /** True when a temporary password is active; user must choose a new one on next login. */
    mustChangePassword: boolean("must_change_password").notNull().default(false),
    /** Set whenever a real password is created or changed. Null for passwordless users. */
    passwordChangedAt: timestamp("password_changed_at", { withTimezone: true }),
    failedLoginAttempts: integer("failed_login_attempts").notNull().default(0),
    /** Non-null means the account is locked until reset/admin password replacement. */
    lockedAt: timestamp("locked_at", { withTimezone: true }),
    passwordExpiryWarningDismissedUntil: timestamp(
      "password_expiry_warning_dismissed_until",
      { withTimezone: true }
    ),
    /** Recent password hashes, newest first. Index 0 matches password_hash. Max length = policy limit. */
    passwordHistory: text("password_history")
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    /** SHA-256 hash of the active password-reset token, if any. */
    passwordResetTokenHash: text("password_reset_token_hash"),
    passwordResetTokenExpiresAt: timestamp("password_reset_token_expires_at", {
      withTimezone: true,
    }),
    /** Non-null means the account is deactivated and cannot sign in until reactivated. */
    deactivatedAt: timestamp("deactivated_at", { withTimezone: true }),
    /**
     * Bumped to invalidate JWTs issued before an admin deactivation or forced
     * password reset. Compared to the version stamped on the session token.
     */
    sessionVersion: integer("session_version").notNull().default(0),
    /** First-login product tour. Resume from `productTourStepId` while `in_progress`. Completed and dismissed stay closed across sessions and deploys until Profile replay. */
    productTourStatus: productTourStatusEnum("product_tour_status")
      .notNull()
      .default("not_started"),
    productTourStepId: text("product_tour_step_id"),
    /** Updated on each successful sign-in (credentials or magic link). */
    lastLoginAt: timestamp("last_login_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    /** Account tier: standard (default) or free (self-service signup). */
    accountTier: accountTierEnum("account_tier").notNull().default("standard"),
    /** Monthly AI runs quota. Null means unlimited (standard tier). 5 is free-tier default. */
    monthlyRunLimit: integer("monthly_run_limit"),
    /** ISO-3166-1 alpha-2 country code from signup. Null for admin-created accounts. */
    signupCountry: text("signup_country"),
    /** Company/organization name from signup. */
    company: text("company"),
    /** Phone number from self-service signup. Null for admin-created accounts. */
    phone: text("phone"),
    /** Regulatory focus area selected at signup. */
    regulatoryFocus: text("regulatory_focus"),
  },
  (t) => ({
    emailUnique: uniqueIndex("workspace_users_email_unique").on(t.email),
    accountTierIdx: index("workspace_users_account_tier_idx").on(t.accountTier),
  })
);

export const passwordPolicySettings = pgTable("password_policy_settings", {
  id: text("id").primaryKey().default("default"),
  expiryDays: integer("expiry_days").notNull().default(90),
  inactivityTimeoutMinutes: integer("inactivity_timeout_minutes")
    .notNull()
    .default(10),
  warningDays: integer("warning_days").notNull().default(14),
  failedLoginAttemptLimit: integer("failed_login_attempt_limit")
    .notNull()
    .default(3),
  passwordHistoryLimit: integer("password_history_limit").notNull().default(3),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

/**
 * EU/EEA signup requests pending manual onboarding (GDPR compliance).
 * These users need admin review before account creation.
 */
export const freeTierWaitlist = pgTable(
  "free_tier_waitlist",
  {
    id: text("id").primaryKey().$defaultFn(() => createId()),
    email: text("email").notNull(),
    name: text("name").notNull(),
    phone: text("phone"),
    company: text("company"),
    country: text("country").notNull(),
    role: userRoleEnum("role").notNull().default("engineer"),
    regulatoryFocus: text("regulatory_focus"),
    passwordHash: text("password_hash").notNull(),
    ipHash: text("ip_hash"),
    userAgent: text("user_agent"),
    tosVersion: text("tos_version").notNull(),
    privacyVersion: text("privacy_version").notNull(),
    consentedAt: timestamp("consented_at", { withTimezone: true }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    /** Set when admin onboards or rejects the request. */
    processedAt: timestamp("processed_at", { withTimezone: true }),
    processedBy: text("processed_by"),
    /** Resulting workspace_users.id if approved. */
    resultingUserId: text("resulting_user_id"),
  },
  (t) => ({
    emailIdx: index("free_tier_waitlist_email_idx").on(t.email),
    createdAtIdx: index("free_tier_waitlist_created_at_idx").on(t.createdAt),
  })
);

/**
 * Non-EU/EEA signup requests pending email verification.
 * Token-verified before creating workspace_users row.
 */
export const signupRequests = pgTable(
  "signup_requests",
  {
    id: text("id").primaryKey().$defaultFn(() => createId()),
    email: text("email").notNull(),
    name: text("name").notNull(),
    phone: text("phone"),
    company: text("company"),
    country: text("country").notNull(),
    role: userRoleEnum("role").notNull().default("engineer"),
    regulatoryFocus: text("regulatory_focus"),
    passwordHash: text("password_hash").notNull(),
    ipHash: text("ip_hash"),
    userAgent: text("user_agent"),
    tosVersion: text("tos_version").notNull(),
    privacyVersion: text("privacy_version").notNull(),
    consentedAt: timestamp("consented_at", { withTimezone: true }).notNull(),
    /** SHA-256 hash of the verification token sent via email. */
    verificationTokenHash: text("verification_token_hash").notNull(),
    verificationTokenExpiresAt: timestamp("verification_token_expires_at", {
      withTimezone: true,
    }).notNull(),
    status: signupRequestStatusEnum("status")
      .notNull()
      .default("pending_verification"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    /** Set when verification completes successfully. */
    verifiedAt: timestamp("verified_at", { withTimezone: true }),
    /** Resulting workspace_users.id after verification. */
    resultingUserId: text("resulting_user_id"),
  },
  (t) => ({
    emailIdx: index("signup_requests_email_idx").on(t.email),
    tokenHashIdx: index("signup_requests_token_hash_idx").on(
      t.verificationTokenHash
    ),
    statusIdx: index("signup_requests_status_idx").on(t.status),
    createdAtIdx: index("signup_requests_created_at_idx").on(t.createdAt),
  })
);

/**
 * Consent audit log for regulatory compliance.
 * Records each consent action with version, timestamp, and browser metadata.
 */
export const userConsents = pgTable(
  "user_consents",
  {
    id: text("id").primaryKey().$defaultFn(() => createId()),
    /** References workspace_users.id once account is created. Null during signup. */
    userId: text("user_id"),
    /** Email address at time of consent (for pre-account consents). */
    email: text("email").notNull(),
    /** Type of consent: tos, optional marketing (plus legacy privacy / age_attestation / ai_training / retention_notice rows). */
    consentType: text("consent_type").notNull(),
    /** Version string of the policy/document being consented to. */
    consentVersion: text("consent_version").notNull(),
    /** True = granted, False = withdrawn */
    granted: boolean("granted").notNull(),
    /** SHA-256 hash of IP address for audit without storing raw IP. */
    ipHash: text("ip_hash"),
    /** Browser user-agent string. */
    userAgent: text("user_agent"),
    /** Source of consent: signup, profile_update, etc. */
    source: text("source").notNull().default("signup"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => ({
    userIdIdx: index("user_consents_user_id_idx").on(t.userId),
    emailIdx: index("user_consents_email_idx").on(t.email),
    consentTypeIdx: index("user_consents_type_idx").on(t.consentType),
    createdAtIdx: index("user_consents_created_at_idx").on(t.createdAt),
  })
);

/**
 * Monthly AI run counts for free-tier quota enforcement.
 * One row per user per month (year_month format: YYYY-MM).
 */
export const monthlyAiRuns = pgTable(
  "monthly_ai_runs",
  {
    id: text("id").primaryKey().$defaultFn(() => createId()),
    userId: text("user_id")
      .notNull()
      .references(() => workspaceUsers.id, { onDelete: "cascade" }),
    /** Format: YYYY-MM (e.g., "2026-12") */
    yearMonth: text("year_month").notNull(),
    runCount: integer("run_count").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => ({
    userYearMonthUnique: uniqueIndex("monthly_ai_runs_user_year_month_unique").on(
      t.userId,
      t.yearMonth
    ),
    userIdIdx: index("monthly_ai_runs_user_id_idx").on(t.userId),
  })
);

export const monthlyAiRunsRelations = relations(monthlyAiRuns, ({ one }) => ({
  user: one(workspaceUsers, {
    fields: [monthlyAiRuns.userId],
    references: [workspaceUsers.id],
  }),
}));

export type InvestigationReportMetadata = {
  toolsUsed: { sixM: boolean; fiveWhy: boolean; brainstorming: boolean };
  otherTools: string;
};

export type DesignVerificationMetadata = {
  revision: string;
  productName: string;
};

export type GenericDocumentMetadata = {
  importWarnings?: string[];
  importedFromFilename?: string;
  demoTemplateId?: string;
  demoTemplateTitle?: string;
  demoTemplateSection?: string;
};

export type ReportMetadata =
  | InvestigationReportMetadata
  | DesignVerificationMetadata
  | GenericDocumentMetadata
  | Record<string, unknown>;

export const reports = pgTable(
  "reports",
  {
    id: text("id").primaryKey().$defaultFn(() => createId()),
    documentType: documentTypeEnum("document_type")
      .notNull()
      .default("investigation_report"),
    documentNo: text("document_no").notNull(),
    date: timestamp("date", { withTimezone: true }).notNull().defaultNow(),
    metadata: jsonb("metadata")
      .$type<ReportMetadata>()
      .notNull()
      .default({}),
    status: reportStatusEnum("status").notNull().default("draft"),
    authorId: text("author_id").notNull(),
    assignedManagerId: text("assigned_manager_id"),
    /** Manager who first reviewed (first comment / in_review actor) for segregation of duties. */
    reviewedById: text("reviewed_by_id"),
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
    deletedById: text("deleted_by_id"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => ({
    documentNoUnique: uniqueIndex("reports_document_no_unique").on(
      t.authorId,
      t.documentType,
      t.documentNo
    ),
    deletedAtIdx: index("reports_deleted_at_idx").on(t.deletedAt),
  })
);

export const reportManagers = pgTable(
  "report_managers",
  {
    reportId: text("report_id")
      .notNull()
      .references(() => reports.id, { onDelete: "cascade" }),
    managerId: text("manager_id")
      .notNull()
      .references(() => workspaceUsers.id, { onDelete: "cascade" }),
    sortOrder: integer("sort_order").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => ({
    pk: primaryKey({ columns: [t.reportId, t.managerId] }),
    managerIdx: index("report_managers_manager_idx").on(t.managerId),
  })
);

export const reportSections = pgTable(
  "report_sections",
  {
    id: text("id").primaryKey().$defaultFn(() => createId()),
    reportId: text("report_id")
      .notNull()
      .references(() => reports.id, { onDelete: "cascade" }),
    section: text("section").notNull(),
    content: jsonb("content").notNull().default({}),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => ({
    uniqueSection: uniqueIndex("report_section_unique").on(t.reportId, t.section),
  })
);

/** Original .docx uploaded at report creation (audit/backup; not loaded on list/get). */
export const reportSourceDocx = pgTable("report_source_docx", {
  reportId: text("report_id")
    .primaryKey()
    .references(() => reports.id, { onDelete: "cascade" }),
  filename: text("filename").notNull(),
  mimeType: text("mime_type").notNull().default(DOCX_MIME_TYPE),
  sizeBytes: integer("size_bytes").notNull(),
  sha256: text("sha256").notNull(),
  data: bytea("data").notNull(),
  uploadedById: text("uploaded_by_id").notNull(),
  uploadedAt: timestamp("uploaded_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

export const criteriaEvaluations = pgTable("criteria_evaluations", {
  id: text("id").primaryKey().$defaultFn(() => createId()),
  reportId: text("report_id")
    .notNull()
    .references(() => reports.id, { onDelete: "cascade" }),
  sectionId: text("section_id")
    .notNull()
    .references(() => reportSections.id, { onDelete: "cascade" }),
  section: text("section").notNull(),
  criterionKey: text("criterion_key").notNull(),
  criterionLabel: text("criterion_label").notNull(),
  status: criterionStatusEnum("status").notNull().default("not_evaluated"),
  reasoning: text("reasoning").notNull().default(""),
  bypassed: boolean("bypassed").notNull().default(false),
  /**
   * Stable hash of the section content that produced this row. Used by the
   * /evaluate route to skip the LLM call when the section content has not
   * changed since the last evaluation (auto-eval dedupe).
   */
  evaluatedContentHash: text("evaluated_content_hash").notNull().default(""),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const reviewCheckRunStatusEnum = pgEnum("review_check_run_status", [
  "running",
  "completed",
  "failed",
]);

export const reviewFindingKindEnum = pgEnum("review_finding_kind", [
  "fixable",
  "needs_human",
]);

export const reviewFindingStatusEnum = pgEnum("review_finding_status", [
  "open",
  "resolved",
  "dismissed",
  "verified",
]);

export const reviewFindingSeverityEnum = pgEnum("review_finding_severity", [
  "critical",
  "major",
  "minor",
]);

export const reviewCheckRuns = pgTable(
  "review_check_runs",
  {
    id: text("id").primaryKey().$defaultFn(() => createId()),
    reportId: text("report_id")
      .notNull()
      .references(() => reports.id, { onDelete: "cascade" }),
    checkId: text("check_id").notNull(),
    status: reviewCheckRunStatusEnum("status").notNull().default("running"),
    contentHash: text("content_hash").notNull().default(""),
    issueCount: integer("issue_count").notNull().default(0),
    error: text("error"),
    startedAt: timestamp("started_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    finishedAt: timestamp("finished_at", { withTimezone: true }),
    createdBy: text("created_by"),
  },
  (t) => ({
    reportCheckStartedIdx: index("review_check_runs_report_check_started_idx").on(
      t.reportId,
      t.checkId,
      t.startedAt
    ),
  })
);

export const reviewFindings = pgTable(
  "review_findings",
  {
    id: text("id").primaryKey().$defaultFn(() => createId()),
    reportId: text("report_id")
      .notNull()
      .references(() => reports.id, { onDelete: "cascade" }),
    checkId: text("check_id").notNull(),
    runId: text("run_id")
      .notNull()
      .references(() => reviewCheckRuns.id, { onDelete: "cascade" }),
    section: text("section"),
    contentPath: text("content_path"),
    anchorText: text("anchor_text").notNull().default(""),
    message: text("message").notNull(),
    severity: reviewFindingSeverityEnum("severity").notNull().default("major"),
    kind: reviewFindingKindEnum("kind").notNull(),
    commentId: text("comment_id").references((): AnyPgColumn => comments.id, {
      onDelete: "set null",
    }),
    status: reviewFindingStatusEnum("status").notNull().default("open"),
    verifiedBy: text("verified_by"),
    verifiedAt: timestamp("verified_at", { withTimezone: true }),
    metadata: jsonb("metadata").notNull().default({}),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => ({
    reportStatusIdx: index("review_findings_report_status_idx").on(
      t.reportId,
      t.status
    ),
    reportCheckIdx: index("review_findings_report_check_idx").on(
      t.reportId,
      t.checkId
    ),
  })
);

export const comments = pgTable("comments", {
  id: text("id").primaryKey().$defaultFn(() => createId()),
  reportId: text("report_id")
    .notNull()
    .references(() => reports.id, { onDelete: "cascade" }),
  /** Reply thread: null = top-level (anchored) comment */
  parentId: text("parent_id").references((): AnyPgColumn => comments.id, {
    onDelete: "cascade",
  }),
  sectionId: text("section_id").references(() => reportSections.id, {
    onDelete: "cascade",
  }),
  section: text("section"),
  authorId: text("author_id").notNull(),
  content: text("content").notNull(),
  anchorText: text("anchor_text").notNull().default(""),
  contentPath: text("content_path"),
  fromPos: integer("from_pos"),
  toPos: integer("to_pos"),
  status: commentStatusEnum("status").notNull().default("open"),
  kind: commentKindEnum("kind").notNull().default("human"),
  source: text("source").notNull().default("app"),
  externalAuthorName: text("external_author_name"),
  externalAuthorInitials: text("external_author_initials"),
  externalCommentId: text("external_comment_id"),
  externalCreatedAt: timestamp("external_created_at", { withTimezone: true }),
  locked: boolean("locked").notNull().default(false),
  /** Links AI-generated comments to the criteria evaluation that emitted them. */
  evaluationId: text("evaluation_id").references(
    (): AnyPgColumn => criteriaEvaluations.id,
    { onDelete: "set null" }
  ),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const reportsRelations = relations(reports, ({ one, many }) => ({
  sections: many(reportSections),
  evaluations: many(criteriaEvaluations),
  comments: many(comments),
  sourceDocx: one(reportSourceDocx),
  managers: many(reportManagers),
  attachments: many(reportAttachments),
  analytics: one(statisticalWorkspaces),
  analyticsRevisions: many(analyticsRevisions),
  reviewRuns: many(reviewCheckRuns),
  reviewFindings: many(reviewFindings),
}));

export const reportManagersRelations = relations(reportManagers, ({ one }) => ({
  report: one(reports, {
    fields: [reportManagers.reportId],
    references: [reports.id],
  }),
  manager: one(workspaceUsers, {
    fields: [reportManagers.managerId],
    references: [workspaceUsers.id],
  }),
}));

export const reportSourceDocxRelations = relations(reportSourceDocx, ({ one }) => ({
  report: one(reports, {
    fields: [reportSourceDocx.reportId],
    references: [reports.id],
  }),
}));

/**
 * Library-side folders for organising reusable attachment assets. Distinct
 * from report-scoped folders — linking a folder to a report snapshots its
 * hierarchy into report_attachment_folders.
 */
export const attachmentLibraryFolders = pgTable(
  "attachment_library_folders",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => createId()),
    ownerId: text("owner_id").notNull(),
    parentId: text("parent_id").references(
      (): AnyPgColumn => attachmentLibraryFolders.id,
      { onDelete: "cascade" }
    ),
    name: text("name").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    archivedAt: timestamp("archived_at", { withTimezone: true }),
  },
  (t) => ({
    ownerIdx: index("attachment_library_folders_owner_idx").on(t.ownerId),
    parentIdx: index("attachment_library_folders_parent_idx").on(t.parentId),
    ownerArchivedIdx: index("attachment_library_folders_owner_archived_idx").on(
      t.ownerId,
      t.archivedAt
    ),
  })
);

/**
 * Canonical attachment bytes and ingest state. One asset may be linked into
 * many reports via report_attachments.asset_id.
 */
export const attachmentAssets = pgTable(
  "attachment_assets",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => createId()),
    ownerId: text("owner_id").notNull(),
    libraryFolderId: text("library_folder_id").references(
      () => attachmentLibraryFolders.id,
      { onDelete: "set null" }
    ),
    /**
     * Report uploads stay off the vault until indexing succeeds. Vault uploads
     * are listed immediately. Existing rows stay listed.
     */
    listedInLibrary: boolean("listed_in_library").notNull().default(true),
    /**
     * Dossier files (docs/dossier-gap-checker-plan.md) never list in the
     * vault, even after ingest succeeds.
     */
    dossierId: text("dossier_id"),
    filename: text("filename").notNull(),
    description: text("description"),
    mimeType: text("mime_type").notNull().default("application/pdf"),
    sizeBytes: integer("size_bytes").notNull().default(0),
    sha256: text("sha256").notNull().default(""),
    stagingObjectKey: text("staging_object_key").notNull(),
    permanentObjectKey: text("permanent_object_key").notNull(),
    gcsGeneration: text("gcs_generation"),
    crc32c: text("crc32c"),
    pageCount: integer("page_count"),
    processingStatus: attachmentProcessingStatusEnum("processing_status")
      .notNull()
      .default("uploading"),
    processingProgress: integer("processing_progress").notNull().default(0),
    processingPage: integer("processing_page"),
    processingError: text("processing_error"),
    activeIngestRunId: text("active_ingest_run_id"),
    uploadedAt: timestamp("uploaded_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
  },
  (t) => ({
    ownerIdx: index("attachment_assets_owner_idx").on(t.ownerId),
    folderIdx: index("attachment_assets_folder_idx").on(t.libraryFolderId),
    ownerActiveIdx: index("attachment_assets_owner_active_idx").on(
      t.ownerId,
      t.deletedAt
    ),
    dossierIdx: index("attachment_assets_dossier_idx").on(t.dossierId),
  })
);

/** Grants another workspace user read/link access to a library asset. */
export const attachmentAccessGrants = pgTable(
  "attachment_access_grants",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => createId()),
    assetId: text("asset_id")
      .notNull()
      .references(() => attachmentAssets.id, { onDelete: "cascade" }),
    granteeUserId: text("grantee_user_id").notNull(),
    grantedById: text("granted_by_id").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => ({
    assetGranteeUnique: uniqueIndex(
      "attachment_access_grants_asset_grantee_unique"
    ).on(t.assetId, t.granteeUserId),
    granteeIdx: index("attachment_access_grants_grantee_idx").on(
      t.granteeUserId
    ),
  })
);

/**
 * User-defined folders for organising a report's PDF evidence. Deleting a
 * folder removes the folder and every nested subfolder and attachment inside
 * it (see the folder DELETE route).
 */
export const reportAttachmentFolders = pgTable(
  "report_attachment_folders",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => createId()),
    reportId: text("report_id")
      .notNull()
      .references(() => reports.id, { onDelete: "cascade" }),
    /** Null = top level of the report's document tree. */
    parentId: text("parent_id").references(
      (): AnyPgColumn => reportAttachmentFolders.id,
      { onDelete: "cascade" }
    ),
    name: text("name").notNull(),
    createdById: text("created_by_id").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => ({
    reportIdx: index("report_attachment_folders_report_idx").on(t.reportId),
    parentIdx: index("report_attachment_folders_parent_idx").on(t.parentId),
  })
);

/**
 * PDF evidence attachments. Source bytes live in GCS; only metadata and
 * integrity fields are stored here. Soft-deleted rows retain bytes for audit.
 */
export const reportAttachments = pgTable(
  "report_attachments",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => createId()),
    reportId: text("report_id")
      .notNull()
      .references(() => reports.id, { onDelete: "cascade" }),
    /**
     * When set, bytes and ingest state are owned by the library asset. Null on
     * legacy rows until backfill completes.
     */
    assetId: text("asset_id").references(() => attachmentAssets.id, {
      onDelete: "restrict",
    }),
    /** Null = top level of the report's document tree. */
    folderId: text("folder_id").references(() => reportAttachmentFolders.id, {
      onDelete: "set null",
    }),
    filename: text("filename").notNull(),
    /**
     * Optional user-authored note (2–3 lines) describing why this file matters.
     * Surfaced in AI chat document context; not embedded into chunk text.
     */
    description: text("description"),
    mimeType: text("mime_type").notNull().default("application/pdf"),
    sizeBytes: integer("size_bytes").notNull().default(0),
    /** Server-computed SHA-256 of source bytes; empty until finalize. */
    sha256: text("sha256").notNull().default(""),
    stagingObjectKey: text("staging_object_key").notNull(),
    permanentObjectKey: text("permanent_object_key").notNull(),
    /** Exact GCS object generation after promotion; null while staging. */
    gcsGeneration: text("gcs_generation"),
    /** Base64 CRC32C from GCS metadata after verification. */
    crc32c: text("crc32c"),
    pageCount: integer("page_count"),
    processingStatus: attachmentProcessingStatusEnum("processing_status")
      .notNull()
      .default("uploading"),
    processingProgress: integer("processing_progress").notNull().default(0),
    /** 1-based page currently being extracted; null when idle. */
    processingPage: integer("processing_page"),
    processingError: text("processing_error"),
    /** Active completed ingest run; FK added in migration to avoid circular create. */
    activeIngestRunId: text("active_ingest_run_id"),
    uploadedById: text("uploaded_by_id").notNull(),
    uploadedAt: timestamp("uploaded_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
    deletedById: text("deleted_by_id"),
  },
  (t) => ({
    reportIdIdx: index("report_attachments_report_id_idx").on(t.reportId),
    reportActiveIdx: index("report_attachments_report_active_idx").on(
      t.reportId,
      t.deletedAt
    ),
    folderIdx: index("report_attachments_folder_idx").on(t.folderId),
    assetIdx: index("report_attachments_asset_idx").on(t.assetId),
    reportAssetUnique: uniqueIndex(
      "report_attachments_report_asset_unique"
    ).on(t.reportId, t.assetId),
  })
);

export const attachmentIngestRuns = pgTable(
  "attachment_ingest_runs",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => createId()),
    attachmentId: text("attachment_id")
      .notNull()
      .references(() => reportAttachments.id, { onDelete: "cascade" }),
    assetId: text("asset_id").references(() => attachmentAssets.id, {
      onDelete: "cascade",
    }),
    reportId: text("report_id")
      .notNull()
      .references(() => reports.id, { onDelete: "cascade" }),
    status: attachmentIngestRunStatusEnum("status").notNull().default("pending"),
    parserVersion: text("parser_version").notNull(),
    extractModelId: text("extract_model_id").notNull(),
    extractPromptVersion: text("extract_prompt_version").notNull(),
    embeddingModelId: text("embedding_model_id").notNull(),
    embeddingDimensions: integer("embedding_dimensions").notNull().default(768),
    sourceGeneration: text("source_generation").notNull(),
    pageCount: integer("page_count"),
    batchCount: integer("batch_count"),
    completedBatchCount: integer("completed_batch_count").notNull().default(0),
    documentSummary: text("document_summary"),
    /**
     * When deterministic table detection last ran over this run's pages. Null
     * means never — either the run predates the feature or it failed — and is
     * what lets `load_table` parse on demand instead of needing a backfill.
     */
    tablesParsedAt: timestamp("tables_parsed_at", { withTimezone: true }),
    error: text("error"),
    startedAt: timestamp("started_at", { withTimezone: true }),
    completedAt: timestamp("completed_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => ({
    attachmentIdx: index("attachment_ingest_runs_attachment_idx").on(
      t.attachmentId
    ),
    assetIdx: index("attachment_ingest_runs_asset_idx").on(t.assetId),
    reportIdx: index("attachment_ingest_runs_report_idx").on(t.reportId),
  })
);

export const documentIngestBatches = pgTable(
  "document_ingest_batches",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => createId()),
    ingestRunId: text("ingest_run_id")
      .notNull()
      .references(() => attachmentIngestRuns.id, { onDelete: "cascade" }),
    attachmentId: text("attachment_id")
      .notNull()
      .references(() => reportAttachments.id, { onDelete: "cascade" }),
    reportId: text("report_id")
      .notNull()
      .references(() => reports.id, { onDelete: "cascade" }),
    batchIndex: integer("batch_index").notNull(),
    pageStart: integer("page_start").notNull(),
    pageEnd: integer("page_end").notNull(),
    /** Deterministic step key for Workflow retry idempotency. */
    stepKey: text("step_key").notNull(),
    tempObjectKey: text("temp_object_key"),
    status: documentIngestBatchStatusEnum("status").notNull().default("pending"),
    error: text("error"),
    batchSummary: text("batch_summary"),
    continuationNote: text("continuation_note"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    completedAt: timestamp("completed_at", { withTimezone: true }),
  },
  (t) => ({
    runBatchUnique: uniqueIndex("document_ingest_batches_run_batch_unique").on(
      t.ingestRunId,
      t.batchIndex
    ),
    stepKeyUnique: uniqueIndex("document_ingest_batches_step_key_unique").on(
      t.stepKey
    ),
  })
);

export const documentPages = pgTable(
  "document_pages",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => createId()),
    ingestRunId: text("ingest_run_id")
      .notNull()
      .references(() => attachmentIngestRuns.id, { onDelete: "cascade" }),
    attachmentId: text("attachment_id")
      .notNull()
      .references(() => reportAttachments.id, { onDelete: "cascade" }),
    assetId: text("asset_id").references(() => attachmentAssets.id, {
      onDelete: "cascade",
    }),
    reportId: text("report_id")
      .notNull()
      .references(() => reports.id, { onDelete: "cascade" }),
    pageNumber: integer("page_number").notNull(),
    printedPageLabel: text("printed_page_label"),
    transcript: text("transcript").notNull().default(""),
    visualInterpretation: text("visual_interpretation").notNull().default(""),
    pageContext: text("page_context"),
    confidence: real("confidence"),
    /** Deterministic heading from the transcript; null when none detected. */
    outlineTitle: text("outline_title"),
    /** Requirement-like IDs on this page (`requirementIds()`), cap 40. */
    identifiers: text("identifiers")
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    /**
     * Null = not classified (OCR wave / text-layer-only / gap). true/false
     * only when Gemini insight or vision actually ran.
     */
    hasTable: boolean("has_table"),
    hasFigure: boolean("has_figure"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => ({
    runPageUnique: uniqueIndex("document_pages_run_page_unique").on(
      t.ingestRunId,
      t.pageNumber
    ),
    reportIdx: index("document_pages_report_idx").on(t.reportId),
    identifiersGinIdx: index("document_pages_identifiers_gin_idx").using(
      "gin",
      t.identifiers
    ),
  })
);

export const documentOutlineSpans = pgTable(
  "document_outline_spans",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => createId()),
    ingestRunId: text("ingest_run_id")
      .notNull()
      .references(() => attachmentIngestRuns.id, { onDelete: "cascade" }),
    attachmentId: text("attachment_id")
      .notNull()
      .references(() => reportAttachments.id, { onDelete: "cascade" }),
    reportId: text("report_id")
      .notNull()
      .references(() => reports.id, { onDelete: "cascade" }),
    ordinal: integer("ordinal").notNull(),
    title: text("title").notNull(),
    pageStart: integer("page_start").notNull(),
    pageEnd: integer("page_end").notNull(),
    identifiers: text("identifiers")
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
  },
  (t) => ({
    runOrdinalUnique: uniqueIndex(
      "document_outline_spans_run_ordinal_unique"
    ).on(t.ingestRunId, t.ordinal),
    reportAttachmentRunIdx: index(
      "document_outline_spans_report_attachment_run_idx"
    ).on(t.reportId, t.attachmentId, t.ingestRunId),
    identifiersGinIdx: index("document_outline_spans_identifiers_gin_idx").using(
      "gin",
      t.identifiers
    ),
  })
);

/**
 * A repeating tabular grammar recovered from a document's page transcripts.
 *
 * Instrument prints are tables of numbers that retrieval cannot serve — every
 * page embeds to nearly the same point and FTS on "192.4" is noise — so the
 * rows are stored as data rather than only as prose. Detection is deterministic
 * (`src/lib/attachments/table-extract.ts`); no model is involved.
 */
export const documentTables = pgTable(
  "document_tables",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => createId()),
    ingestRunId: text("ingest_run_id")
      .notNull()
      .references(() => attachmentIngestRuns.id, { onDelete: "cascade" }),
    attachmentId: text("attachment_id")
      .notNull()
      .references(() => reportAttachments.id, { onDelete: "cascade" }),
    assetId: text("asset_id").references(() => attachmentAssets.id, {
      onDelete: "cascade",
    }),
    reportId: text("report_id")
      .notNull()
      .references(() => reports.id, { onDelete: "cascade" }),
    /** Position within the run, largest table first. */
    ordinal: integer("ordinal").notNull(),
    /** Column names and inferred cell types, in column order. */
    columns: jsonb("columns")
      .$type<Array<{ name: string; type: string }>>()
      .notNull(),
    /** Cell-shape signature, e.g. "date|time|value x9". Diagnostics only. */
    signature: text("signature").notNull(),
    pageStart: integer("page_start").notNull(),
    pageEnd: integer("page_end").notNull(),
    /** Rows actually stored, after any truncation. */
    rowCount: integer("row_count").notNull(),
    /** True when the detected table was longer than the per-table cap. */
    truncated: boolean("truncated").notNull().default(false),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => ({
    runOrdinalUnique: uniqueIndex("document_tables_run_ordinal_unique").on(
      t.ingestRunId,
      t.ordinal
    ),
    reportIdx: index("document_tables_report_idx").on(t.reportId),
    attachmentIdx: index("document_tables_attachment_idx").on(t.attachmentId),
  })
);

/**
 * One record of a detected table. Cells stay raw strings: the point is to hand
 * back exactly what the instrument printed, and the worksheet parses numbers
 * itself. `pageNumber` is what makes a loaded column citable.
 */
export const documentTableRows = pgTable(
  "document_table_rows",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => createId()),
    tableId: text("table_id")
      .notNull()
      .references(() => documentTables.id, { onDelete: "cascade" }),
    ordinal: integer("ordinal").notNull(),
    pageNumber: integer("page_number").notNull(),
    values: text("values")
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
  },
  (t) => ({
    tableOrdinalUnique: uniqueIndex(
      "document_table_rows_table_ordinal_unique"
    ).on(t.tableId, t.ordinal),
  })
);

export const documentChunks = pgTable(
  "document_chunks",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => createId()),
    ingestRunId: text("ingest_run_id")
      .notNull()
      .references(() => attachmentIngestRuns.id, { onDelete: "cascade" }),
    attachmentId: text("attachment_id")
      .notNull()
      .references(() => reportAttachments.id, { onDelete: "cascade" }),
    assetId: text("asset_id").references(() => attachmentAssets.id, {
      onDelete: "cascade",
    }),
    reportId: text("report_id")
      .notNull()
      .references(() => reports.id, { onDelete: "cascade" }),
    pageId: text("page_id")
      .notNull()
      .references(() => documentPages.id, { onDelete: "cascade" }),
    pageNumber: integer("page_number").notNull(),
    ordinal: integer("ordinal").notNull(),
    rawText: text("raw_text").notNull(),
    contextualText: text("contextual_text").notNull(),
    sourceKind: documentChunkSourceKindEnum("source_kind").notNull(),
    embedding: vector("embedding", { dimensions: 768 }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => ({
    runPageOrdinalUnique: uniqueIndex(
      "document_chunks_run_page_ordinal_unique"
    ).on(t.ingestRunId, t.pageNumber, t.ordinal),
    reportActiveIdx: index("document_chunks_report_idx").on(t.reportId),
    attachmentIdx: index("document_chunks_attachment_idx").on(t.attachmentId),
  })
);

export const storageOutbox = pgTable(
  "storage_outbox",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => createId()),
    kind: text("kind").notNull(),
    bucket: text("bucket").notNull(),
    objectKey: text("object_key").notNull(),
    gcsGeneration: text("gcs_generation"),
    reportId: text("report_id"),
    attachmentId: text("attachment_id"),
    status: storageOutboxStatusEnum("status").notNull().default("pending"),
    attempts: integer("attempts").notNull().default(0),
    lastError: text("last_error"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    processedAt: timestamp("processed_at", { withTimezone: true }),
  },
  (t) => ({
    statusIdx: index("storage_outbox_status_idx").on(t.status, t.createdAt),
  })
);

export const sectionsRelations = relations(reportSections, ({ one, many }) => ({
  report: one(reports, {
    fields: [reportSections.reportId],
    references: [reports.id],
  }),
  evaluations: many(criteriaEvaluations),
  comments: many(comments),
}));

export const evaluationsRelations = relations(criteriaEvaluations, ({ one }) => ({
  report: one(reports, {
    fields: [criteriaEvaluations.reportId],
    references: [reports.id],
  }),
  section: one(reportSections, {
    fields: [criteriaEvaluations.sectionId],
    references: [reportSections.id],
  }),
}));

export const commentsRelations = relations(comments, ({ one, many }) => ({
  report: one(reports, {
    fields: [comments.reportId],
    references: [reports.id],
  }),
  section: one(reportSections, {
    fields: [comments.sectionId],
    references: [reportSections.id],
  }),
  parent: one(comments, {
    fields: [comments.parentId],
    references: [comments.id],
    relationName: "comment_thread",
  }),
  replies: many(comments, { relationName: "comment_thread" }),
}));

export const reviewCheckRunsRelations = relations(reviewCheckRuns, ({ one, many }) => ({
  report: one(reports, {
    fields: [reviewCheckRuns.reportId],
    references: [reports.id],
  }),
  findings: many(reviewFindings),
}));

export const reviewFindingsRelations = relations(reviewFindings, ({ one }) => ({
  report: one(reports, {
    fields: [reviewFindings.reportId],
    references: [reports.id],
  }),
  run: one(reviewCheckRuns, {
    fields: [reviewFindings.runId],
    references: [reviewCheckRuns.id],
  }),
  comment: one(comments, {
    fields: [reviewFindings.commentId],
    references: [comments.id],
  }),
}));

/**
 * Drafting-assistant chat thread. A report can have many named sessions
 * (like Cursor's chat history), so an engineer can start a fresh conversation
 * for a new task without losing prior context. Title is derived from the first
 * user message and can be blank until then.
 */
export const chatSessions = pgTable(
  "chat_sessions",
  {
    id: text("id").primaryKey().$defaultFn(() => createId()),
    reportId: text("report_id")
      .notNull()
      .references(() => reports.id, { onDelete: "cascade" }),
    /**
     * Which assistant owns the thread. `report` is the drafting chat;
     * `analytics` is the Statistical Analysis assistant. Must be filtered on
     * every list/create/find or analytics threads leak into the report UI.
     */
    surface: text("surface").notNull().default("report"),
    title: text("title").notNull().default(""),
    /**
     * `running` while the server is still generating after the client
     * disconnects (tab close). Explicit Cancel sets `cancel_requested`.
     */
    assistantTurnStatus: chatAssistantTurnStatusEnum("assistant_turn_status")
      .notNull()
      .default("idle"),
    assistantTurnStartedAt: timestamp("assistant_turn_started_at", {
      withTimezone: true,
    }),
    /**
     * Server-owned remaining-section queue. The client auto-continues while
     * items remain and the plan is not paused. Cancel sets paused.
     */
    pendingPlan: jsonb("pending_plan"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => ({
    reportSurfaceUpdatedIdx: index("chat_sessions_report_surface_updated_idx").on(
      t.reportId,
      t.surface,
      t.updatedAt
    ),
  })
);

/**
 * Report drafting-assistant chat transcript, grouped into sessions.
 * `parts` stores the AI SDK v6 UIMessage `parts` array verbatim (text +
 * tool-call/tool-result parts), so the transcript rehydrates with the same
 * proposal cards it showed live. Proposed edits themselves live in `comments`
 * (kind `ai_fix`), so this table never needs to reference suggestions.
 */
export const chatMessages = pgTable(
  "chat_messages",
  {
    id: text("id").primaryKey().$defaultFn(() => createId()),
    reportId: text("report_id")
      .notNull()
      .references(() => reports.id, { onDelete: "cascade" }),
    /** Owning session. Nullable for legacy rows created before sessions existed. */
    sessionId: text("session_id").references(() => chatSessions.id, {
      onDelete: "cascade",
    }),
    role: chatMessageRoleEnum("role").notNull(),
    /** AI SDK v6 UIMessage.parts (text + tool parts). */
    parts: jsonb("parts").notNull().default([]),
    /**
     * Which config produced an assistant turn — `ChatAssistantTurnMetadata`
     * (pace, model id, thinking level, prompt version, chatTarget). The
     * composer shows the user "Quick"/"Deep" and never a model name, so this
     * is the only record of what actually answered. User turns store
     * `{ chatTarget }` so mixed Report + Analytics threads stay readable.
     * Empty for legacy rows.
     */
    metadata: jsonb("metadata").notNull().default({}),
    /** workspace_users.id for user turns; null for assistant turns. */
    authorId: text("author_id"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => ({
    reportCreatedIdx: index("chat_messages_report_created_idx").on(
      t.reportId,
      t.createdAt
    ),
    sessionCreatedIdx: index("chat_messages_session_created_idx").on(
      t.sessionId,
      t.createdAt
    ),
  })
);

/**
 * Engineer-typed statements for one report. Document chat reads the live
 * rows into the system prompt and the citation keep-list. Soft-deleted rows
 * stay for the audit trail (`stated_fact_added` / `stated_fact_deleted`).
 * A row is one sentence, not a recognized equipment id.
 */
export const reportStatedFacts = pgTable(
  "report_stated_facts",
  {
    id: text("id").primaryKey().$defaultFn(() => createId()),
    reportId: text("report_id")
      .notNull()
      .references(() => reports.id, { onDelete: "cascade" }),
    /** Unused for statement rows. Kept so existing databases do not need a rebuild. */
    entityText: text("entity_text").notNull().default(""),
    entityNormalized: text("entity_normalized").notNull().default(""),
    valueText: text("value_text").notNull(),
    valueKind: text("value_kind").notNull(),
    valueNormalized: text("value_normalized").notNull(),
    /** Sentence the engineer typed, in their language. Not injected into the prompt. */
    sourceText: text("source_text").notNull(),
    sourceMessageId: text("source_message_id").references(() => chatMessages.id, {
      onDelete: "set null",
    }),
    createdBy: text("created_by").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    deletedBy: text("deleted_by"),
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
  },
  (t) => ({
    reportLiveIdx: index("report_stated_facts_report_live_idx").on(
      t.reportId,
      t.deletedAt
    ),
    liveUnique: uniqueIndex("report_stated_facts_live_unique")
      .on(t.reportId, t.entityNormalized, t.valueNormalized)
      .where(sql`${t.deletedAt} IS NULL`),
  })
);

/**
 * Persistent cache for Gemini math-extraction results, keyed by SHA-256 of the
 * source image bytes. Survives report deletion so re-importing the same DOCX
 * (or a new report with the same formula) never hits the LLM twice.
 */
export const mathExtractionCache = pgTable("math_extraction_cache", {
  imageHash: text("image_hash").primaryKey(),
  latex: text("latex").notNull(),
  mathml: text("mathml").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

/** Append-only Part 11 audit trail (hash chain enforced in DB triggers). */
export const auditEvents = pgTable(
  "audit_events",
  {
    id: text("id").primaryKey().$defaultFn(() => createId()),
    seq: bigint("seq", { mode: "number" }).generatedAlwaysAsIdentity().notNull(),
    reportId: text("report_id"),
    actorId: text("actor_id").notNull(),
    actorName: text("actor_name").notNull(),
    actorRole: text("actor_role").notNull(),
    action: auditActionEnum("action").notNull(),
    entityType: auditEntityEnum("entity_type").notNull(),
    entityId: text("entity_id").notNull(),
    summary: text("summary").notNull(),
    oldValue: jsonb("old_value"),
    newValue: jsonb("new_value"),
    metadata: jsonb("metadata").notNull().default({}),
    prevHash: text("prev_hash").notNull().default(""),
    hash: text("hash").notNull().default(""),
    payloadVersion: integer("payload_version").notNull().default(1),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => ({
    reportSeqIdx: index("audit_events_report_seq_idx").on(t.reportId, t.seq),
    actorCreatedIdx: index("audit_events_actor_created_idx").on(
      t.actorId,
      t.createdAt
    ),
    entityIdx: index("audit_events_entity_idx").on(t.entityType, t.entityId),
  })
);

/** Git-like section content history: base snapshot + JSON-Patch diffs. */
export const sectionContentVersions = pgTable(
  "section_content_versions",
  {
    id: text("id").primaryKey().$defaultFn(() => createId()),
    reportId: text("report_id")
      .notNull()
      .references(() => reports.id, { onDelete: "cascade" }),
    section: text("section").notNull(),
    versionNo: integer("version_no").notNull(),
    isSnapshot: boolean("is_snapshot").notNull().default(false),
    contentSnapshot: jsonb("content_snapshot"),
    diff: jsonb("diff"),
    contentHash: text("content_hash").notNull(),
    auditEventId: text("audit_event_id")
      .notNull()
      .references(() => auditEvents.id, { onDelete: "restrict" }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => ({
    reportSectionVersionUnique: uniqueIndex(
      "section_content_versions_report_section_version_unique"
    ).on(t.reportId, t.section, t.versionNo),
  })
);

/** Part 11 Subpart C electronic signature records. */
export const electronicSignatures = pgTable("electronic_signatures", {
  id: text("id").primaryKey().$defaultFn(() => createId()),
  reportId: text("report_id")
    .notNull()
    .references(() => reports.id, { onDelete: "cascade" }),
  signerId: text("signer_id").notNull(),
  signerName: text("signer_name").notNull(),
  meaning: signatureMeaningEnum("meaning").notNull(),
  signedAt: timestamp("signed_at", { withTimezone: true }).notNull().defaultNow(),
  authMethod: text("auth_method").notNull().default("password"),
  /** SHA-256 hash of all section content at signing time. */
  contentHash: text("content_hash"),
  /** Monotonic version sequence across all sections at signing time. */
  signedVersionSeq: integer("signed_version_seq"),
  auditEventId: text("audit_event_id")
    .notNull()
    .references(() => auditEvents.id, { onDelete: "restrict" }),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

export const retentionSettings = pgTable("retention_settings", {
  id: text("id").primaryKey().default("default"),
  reportRetentionDays: integer("report_retention_days").notNull().default(2555),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

export const aiUsageFeatureEnum = pgEnum("ai_usage_feature", [
  "criteria_evaluation",
  "suggestion_generation",
  "document_chat",
  "analytics_chat",
  "document_ingest",
  "document_embedding",
  "document_review_extract",
  "math_extraction",
  "chart_extraction",
  "docx_image_description",
  "voice_transcribe",
  "review_check",
  "dossier_checks",
]);

export const aiBudgetSettings = pgTable("ai_budget_settings", {
  id: text("id").primaryKey().default("default"),
  monthlyBudgetUsd: real("monthly_budget_usd").notNull().default(500),
  enforceHardLimit: boolean("enforce_hard_limit").notNull().default(true),
  warningThresholdPercent: integer("warning_threshold_percent")
    .notNull()
    .default(80),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

export const aiUsageEvents = pgTable(
  "ai_usage_events",
  {
    id: text("id").primaryKey(),
    occurredAt: timestamp("occurred_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    yearMonth: text("year_month").notNull(),
    feature: aiUsageFeatureEnum("feature").notNull(),
    modelId: text("model_id").notNull(),
    inputTokens: integer("input_tokens").notNull().default(0),
    outputTokens: integer("output_tokens").notNull().default(0),
    estimatedCostUsd: real("estimated_cost_usd").notNull(),
    reportId: text("report_id").references(() => reports.id, {
      onDelete: "set null",
    }),
    userId: text("user_id").references(() => workspaceUsers.id, {
      onDelete: "set null",
    }),
    metadata: jsonb("metadata").notNull().default({}),
  },
  (t) => ({
    yearMonthIdx: index("ai_usage_events_year_month_idx").on(t.yearMonth),
    featureIdx: index("ai_usage_events_year_month_feature_idx").on(
      t.yearMonth,
      t.feature
    ),
  })
);

export const attachmentPageBudgetSettings = pgTable(
  "attachment_page_budget_settings",
  {
    id: text("id").primaryKey().default("default"),
    monthlyPageLimit: integer("monthly_page_limit").notNull().default(100_000),
    enforceHardLimit: boolean("enforce_hard_limit").notNull().default(true),
    warningThresholdPercent: integer("warning_threshold_percent")
      .notNull()
      .default(80),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  }
);

export const attachmentPageUsageEvents = pgTable(
  "attachment_page_usage_events",
  {
    id: text("id").primaryKey(),
    occurredAt: timestamp("occurred_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    yearMonth: text("year_month").notNull(),
    pageCount: integer("page_count").notNull(),
    attachmentId: text("attachment_id")
      .notNull()
      .references(() => reportAttachments.id, { onDelete: "cascade" }),
    reportId: text("report_id").references(() => reports.id, {
      onDelete: "set null",
    }),
    ingestRunId: text("ingest_run_id")
      .notNull()
      .references(() => attachmentIngestRuns.id, { onDelete: "cascade" }),
    metadata: jsonb("metadata").notNull().default({}),
  },
  (t) => ({
    yearMonthIdx: index("attachment_page_usage_events_year_month_idx").on(
      t.yearMonth
    ),
    ingestRunUnique: uniqueIndex(
      "attachment_page_usage_events_ingest_run_unique"
    ).on(t.ingestRunId),
  })
);

export const voiceBudgetSettings = pgTable("voice_budget_settings", {
  id: text("id").primaryKey().default("default"),
  monthlyMinuteLimit: integer("monthly_minute_limit").notNull().default(100_000),
  enforceHardLimit: boolean("enforce_hard_limit").notNull().default(true),
  warningThresholdPercent: integer("warning_threshold_percent")
    .notNull()
    .default(80),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

/** Workspace-wide stored-attachment cap (not a monthly cycle). Default 100 GiB. */
export const attachmentStorageBudgetSettings = pgTable(
  "attachment_storage_budget_settings",
  {
    id: text("id").primaryKey().default("default"),
    byteLimit: bigint("byte_limit", { mode: "number" })
      .notNull()
      .default(107_374_182_400),
    enforceHardLimit: boolean("enforce_hard_limit").notNull().default(true),
    warningThresholdPercent: integer("warning_threshold_percent")
      .notNull()
      .default(80),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  }
);

export const voiceUsageEvents = pgTable(
  "voice_usage_events",
  {
    id: text("id").primaryKey(),
    occurredAt: timestamp("occurred_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    yearMonth: text("year_month").notNull(),
    audioSeconds: integer("audio_seconds").notNull(),
    reportId: text("report_id").references(() => reports.id, {
      onDelete: "set null",
    }),
    userId: text("user_id").references(() => workspaceUsers.id, {
      onDelete: "set null",
    }),
    metadata: jsonb("metadata").notNull().default({}),
  },
  (t) => ({
    yearMonthIdx: index("voice_usage_events_year_month_idx").on(t.yearMonth),
  })
);

export const auditEventsRelations = relations(auditEvents, ({ one, many }) => ({
  report: one(reports, {
    fields: [auditEvents.reportId],
    references: [reports.id],
  }),
  sectionVersions: many(sectionContentVersions),
  signatures: many(electronicSignatures),
}));

export const sectionContentVersionsRelations = relations(
  sectionContentVersions,
  ({ one }) => ({
    report: one(reports, {
      fields: [sectionContentVersions.reportId],
      references: [reports.id],
    }),
    auditEvent: one(auditEvents, {
      fields: [sectionContentVersions.auditEventId],
      references: [auditEvents.id],
    }),
  })
);

export const electronicSignaturesRelations = relations(
  electronicSignatures,
  ({ one }) => ({
    report: one(reports, {
      fields: [electronicSignatures.reportId],
      references: [reports.id],
    }),
    auditEvent: one(auditEvents, {
      fields: [electronicSignatures.auditEventId],
      references: [auditEvents.id],
    }),
  })
);

export const reportAttachmentsRelations = relations(
  reportAttachments,
  ({ one, many }) => ({
    report: one(reports, {
      fields: [reportAttachments.reportId],
      references: [reports.id],
    }),
    asset: one(attachmentAssets, {
      fields: [reportAttachments.assetId],
      references: [attachmentAssets.id],
    }),
    ingestRuns: many(attachmentIngestRuns),
  })
);

export const attachmentLibraryFoldersRelations = relations(
  attachmentLibraryFolders,
  ({ one, many }) => ({
    parent: one(attachmentLibraryFolders, {
      fields: [attachmentLibraryFolders.parentId],
      references: [attachmentLibraryFolders.id],
      relationName: "libraryFolderChildren",
    }),
    children: many(attachmentLibraryFolders, {
      relationName: "libraryFolderChildren",
    }),
    assets: many(attachmentAssets),
  })
);

export const attachmentAssetsRelations = relations(
  attachmentAssets,
  ({ one, many }) => ({
    libraryFolder: one(attachmentLibraryFolders, {
      fields: [attachmentAssets.libraryFolderId],
      references: [attachmentLibraryFolders.id],
    }),
    accessGrants: many(attachmentAccessGrants),
    reportLinks: many(reportAttachments),
    ingestRuns: many(attachmentIngestRuns),
  })
);

export const attachmentAccessGrantsRelations = relations(
  attachmentAccessGrants,
  ({ one }) => ({
    asset: one(attachmentAssets, {
      fields: [attachmentAccessGrants.assetId],
      references: [attachmentAssets.id],
    }),
  })
);

export const attachmentIngestRunsRelations = relations(
  attachmentIngestRuns,
  ({ one, many }) => ({
    attachment: one(reportAttachments, {
      fields: [attachmentIngestRuns.attachmentId],
      references: [reportAttachments.id],
    }),
    asset: one(attachmentAssets, {
      fields: [attachmentIngestRuns.assetId],
      references: [attachmentAssets.id],
    }),
    report: one(reports, {
      fields: [attachmentIngestRuns.reportId],
      references: [reports.id],
    }),
    batches: many(documentIngestBatches),
    pages: many(documentPages),
    chunks: many(documentChunks),
    outlineSpans: many(documentOutlineSpans),
  })
);

export const documentIngestBatchesRelations = relations(
  documentIngestBatches,
  ({ one }) => ({
    ingestRun: one(attachmentIngestRuns, {
      fields: [documentIngestBatches.ingestRunId],
      references: [attachmentIngestRuns.id],
    }),
  })
);

export const documentPagesRelations = relations(
  documentPages,
  ({ one, many }) => ({
    ingestRun: one(attachmentIngestRuns, {
      fields: [documentPages.ingestRunId],
      references: [attachmentIngestRuns.id],
    }),
    chunks: many(documentChunks),
  })
);

export const documentOutlineSpansRelations = relations(
  documentOutlineSpans,
  ({ one }) => ({
    ingestRun: one(attachmentIngestRuns, {
      fields: [documentOutlineSpans.ingestRunId],
      references: [attachmentIngestRuns.id],
    }),
    attachment: one(reportAttachments, {
      fields: [documentOutlineSpans.attachmentId],
      references: [reportAttachments.id],
    }),
    report: one(reports, {
      fields: [documentOutlineSpans.reportId],
      references: [reports.id],
    }),
  })
);

export const documentChunksRelations = relations(documentChunks, ({ one }) => ({
  ingestRun: one(attachmentIngestRuns, {
    fields: [documentChunks.ingestRunId],
    references: [attachmentIngestRuns.id],
  }),
  page: one(documentPages, {
    fields: [documentChunks.pageId],
    references: [documentPages.id],
  }),
}));

export const documentTablesRelations = relations(
  documentTables,
  ({ one, many }) => ({
    ingestRun: one(attachmentIngestRuns, {
      fields: [documentTables.ingestRunId],
      references: [attachmentIngestRuns.id],
    }),
    attachment: one(reportAttachments, {
      fields: [documentTables.attachmentId],
      references: [reportAttachments.id],
    }),
    rows: many(documentTableRows),
  })
);

export const documentTableRowsRelations = relations(
  documentTableRows,
  ({ one }) => ({
    table: one(documentTables, {
      fields: [documentTableRows.tableId],
      references: [documentTables.id],
    }),
  })
);

export const statisticalWorkspaces = pgTable(
  "statistical_workspaces",
  {
    id: text("id").primaryKey().$defaultFn(() => createId()),
    name: text("name").notNull().default("Worksheet"),
    reportId: text("report_id")
      .notNull()
      .references(() => reports.id, { onDelete: "cascade" }),
    worksheet: jsonb("worksheet").notNull(),
    version: integer("version").notNull().default(1),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => ({
    reportIdUnique: uniqueIndex("statistical_workspaces_report_id_unique").on(
      t.reportId
    ),
  })
);

export const statisticalAnalyses = pgTable(
  "statistical_analyses",
  {
    id: text("id").primaryKey().$defaultFn(() => createId()),
    workspaceId: text("workspace_id")
      .notNull()
      .references(() => statisticalWorkspaces.id, { onDelete: "cascade" }),
    kind: text("kind").notNull().default("capability_sixpack_normal"),
    title: text("title").notNull(),
    config: jsonb("config").notNull(),
    results: jsonb("results").notNull(),
    /** PNG captured from Analytics UI for document insert; null until preview is saved. */
    previewImage: jsonb("preview_image"),
    sourceHash: text("source_hash").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => ({
    workspaceCreatedIdx: index("statistical_analyses_workspace_created_idx").on(
      t.workspaceId,
      t.createdAt
    ),
  })
);

export const statisticalWorkspacesRelations = relations(
  statisticalWorkspaces,
  ({ one, many }) => ({
    report: one(reports, {
      fields: [statisticalWorkspaces.reportId],
      references: [reports.id],
    }),
    analyses: many(statisticalAnalyses),
  })
);

export const statisticalAnalysesRelations = relations(
  statisticalAnalyses,
  ({ one }) => ({
    workspace: one(statisticalWorkspaces, {
      fields: [statisticalAnalyses.workspaceId],
      references: [statisticalWorkspaces.id],
    }),
  })
);

export const documentRevisionSourceEnum = pgEnum("document_revision_source", [
  "agent_turn",
  "manual",
]);

/** One product version of Analytics (worksheet + plots), idle-coalesced like document History. */
export const analyticsRevisions = pgTable(
  "analytics_revisions",
  {
    id: text("id").primaryKey().$defaultFn(() => createId()),
    reportId: text("report_id")
      .notNull()
      .references(() => reports.id, { onDelete: "cascade" }),
    revisionNo: integer("revision_no").notNull(),
    source: documentRevisionSourceEnum("source").notNull().default("manual"),
    /** `worksheet` coalesces; `analysis` always inserts a new History row. */
    kind: text("kind").notNull().default("worksheet"),
    summary: text("summary").notNull().default(""),
    createdBy: text("created_by"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    worksheet: jsonb("worksheet").notNull(),
    analyses: jsonb("analyses").notNull().default([]),
    contentHash: text("content_hash").notNull(),
  },
  (t) => ({
    reportRevisionUnique: uniqueIndex(
      "analytics_revisions_report_revision_unique"
    ).on(t.reportId, t.revisionNo),
    reportCreatedIdx: index("analytics_revisions_report_created_idx").on(
      t.reportId,
      t.createdAt
    ),
  })
);

export const analyticsRevisionsRelations = relations(
  analyticsRevisions,
  ({ one }) => ({
    report: one(reports, {
      fields: [analyticsRevisions.reportId],
      references: [reports.id],
    }),
  })
);

/** One product version of the report (Agent turn or idle-coalesced human edits). */
export const documentRevisions = pgTable(
  "document_revisions",
  {
    id: text("id").primaryKey().$defaultFn(() => createId()),
    reportId: text("report_id")
      .notNull()
      .references(() => reports.id, { onDelete: "cascade" }),
    revisionNo: integer("revision_no").notNull(),
    source: documentRevisionSourceEnum("source").notNull().default("agent_turn"),
    chatSessionId: text("chat_session_id").references(() => chatSessions.id, {
      onDelete: "set null",
    }),
    chatMessageId: text("chat_message_id").references(() => chatMessages.id, {
      onDelete: "set null",
    }),
    summary: text("summary").notNull().default(""),
    createdBy: text("created_by"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => ({
    reportRevisionUnique: uniqueIndex(
      "document_revisions_report_revision_unique"
    ).on(t.reportId, t.revisionNo),
    reportCreatedIdx: index("document_revisions_report_created_idx").on(
      t.reportId,
      t.createdAt
    ),
  })
);

export const documentRevisionSections = pgTable(
  "document_revision_sections",
  {
    id: text("id").primaryKey().$defaultFn(() => createId()),
    revisionId: text("revision_id")
      .notNull()
      .references(() => documentRevisions.id, { onDelete: "cascade" }),
    section: text("section").notNull(),
    content: jsonb("content").notNull().default({}),
    contentHash: text("content_hash").notNull(),
  },
  (t) => ({
    revisionSectionUnique: uniqueIndex(
      "document_revision_sections_revision_section_unique"
    ).on(t.revisionId, t.section),
  })
);

export const documentRevisionsRelations = relations(
  documentRevisions,
  ({ one, many }) => ({
    report: one(reports, {
      fields: [documentRevisions.reportId],
      references: [reports.id],
    }),
    sections: many(documentRevisionSections),
  })
);

export const documentRevisionSectionsRelations = relations(
  documentRevisionSections,
  ({ one }) => ({
    revision: one(documentRevisions, {
      fields: [documentRevisionSections.revisionId],
      references: [documentRevisions.id],
    }),
  })
);

export type ReportStatus = (typeof reportStatusEnum.enumValues)[number];
export type DocumentType = (typeof documentTypeEnum.enumValues)[number];
/** Free-text section key; validated by the document-type registry at write time. */
export type SectionType = string;
export type InvestigationSectionType =
  (typeof INVESTIGATION_SECTION_TYPES)[number];
export type CriterionStatus = (typeof criterionStatusEnum.enumValues)[number];
export type CommentStatus = (typeof commentStatusEnum.enumValues)[number];
export type CommentKind = (typeof commentKindEnum.enumValues)[number];
export type ChatMessageRole = (typeof chatMessageRoleEnum.enumValues)[number];
export type AuditAction = (typeof auditActionEnum.enumValues)[number];
export type AuditEntity = (typeof auditEntityEnum.enumValues)[number];
export type SignatureMeaning = (typeof signatureMeaningEnum.enumValues)[number];
export type AttachmentProcessingStatus =
  (typeof attachmentProcessingStatusEnum.enumValues)[number];
export type AttachmentIngestRunStatus =
  (typeof attachmentIngestRunStatusEnum.enumValues)[number];
export type DocumentIngestBatchStatus =
  (typeof documentIngestBatchStatusEnum.enumValues)[number];
export type DocumentChunkSourceKind =
  (typeof documentChunkSourceKindEnum.enumValues)[number];
export type StorageOutboxStatus =
  (typeof storageOutboxStatusEnum.enumValues)[number];
export type ProductTourStatus =
  (typeof productTourStatusEnum.enumValues)[number];
export type DocumentRevisionSource =
  (typeof documentRevisionSourceEnum.enumValues)[number];
export type AiUsageFeature = (typeof aiUsageFeatureEnum.enumValues)[number];
export type ReviewCheckRunStatus =
  (typeof reviewCheckRunStatusEnum.enumValues)[number];
export type ReviewFindingKind =
  (typeof reviewFindingKindEnum.enumValues)[number];
export type ReviewFindingStatus =
  (typeof reviewFindingStatusEnum.enumValues)[number];
export type ReviewFindingSeverity =
  (typeof reviewFindingSeverityEnum.enumValues)[number];
export type AccountTier = (typeof accountTierEnum.enumValues)[number];
export type SignupRequestStatus =
  (typeof signupRequestStatusEnum.enumValues)[number];

export * from "./auth";
export * from "./dossier";
export * from "./review-batches";
