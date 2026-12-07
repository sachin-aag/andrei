ALTER TYPE "public"."audit_action" ADD VALUE IF NOT EXISTS 'dossier_created';--> statement-breakpoint
ALTER TYPE "public"."audit_action" ADD VALUE IF NOT EXISTS 'dossier_updated';--> statement-breakpoint
ALTER TYPE "public"."audit_action" ADD VALUE IF NOT EXISTS 'dossier_deleted';--> statement-breakpoint
ALTER TYPE "public"."audit_action" ADD VALUE IF NOT EXISTS 'dossier_scope_updated';--> statement-breakpoint
ALTER TYPE "public"."audit_action" ADD VALUE IF NOT EXISTS 'dossier_file_added';--> statement-breakpoint
ALTER TYPE "public"."audit_action" ADD VALUE IF NOT EXISTS 'dossier_classification_changed';--> statement-breakpoint
ALTER TYPE "public"."audit_action" ADD VALUE IF NOT EXISTS 'dossier_slot_status_changed';--> statement-breakpoint
ALTER TYPE "public"."audit_entity" ADD VALUE IF NOT EXISTS 'dossier';--> statement-breakpoint
CREATE TYPE "public"."dossier_access_role" AS ENUM('editor', 'viewer');--> statement-breakpoint
CREATE TYPE "public"."dossier_read_state" AS ENUM('pending', 'ok', 'unsupported', 'encrypted', 'failed');--> statement-breakpoint
CREATE TYPE "public"."dossier_assignment_method" AS ENUM('rule', 'llm', 'user');--> statement-breakpoint
CREATE TYPE "public"."dossier_assignment_state" AS ENUM('auto_accepted', 'queued', 'confirmed', 'rejected');--> statement-breakpoint
CREATE TYPE "public"."dossier_slot_state" AS ENUM('missing', 'not_applicable');--> statement-breakpoint
CREATE TABLE "dossiers" (
	"id" text PRIMARY KEY NOT NULL,
	"owner_id" text NOT NULL,
	"name" text NOT NULL,
	"regime" text DEFAULT 'ivdr' NOT NULL,
	"holder_report_id" text,
	"scope" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"scope_confirmed_by" text,
	"scope_confirmed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "dossier_access" (
	"dossier_id" text NOT NULL,
	"user_id" text NOT NULL,
	"role" "dossier_access_role" DEFAULT 'viewer' NOT NULL,
	"granted_by" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "dossier_access_dossier_id_user_id_pk" PRIMARY KEY("dossier_id","user_id")
);
--> statement-breakpoint
CREATE TABLE "dossier_folders" (
	"id" text PRIMARY KEY NOT NULL,
	"dossier_id" text NOT NULL,
	"parent_id" text,
	"name" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "dossier_documents" (
	"id" text PRIMARY KEY NOT NULL,
	"dossier_id" text NOT NULL,
	"doc_number" text,
	"title" text DEFAULT '' NOT NULL,
	"device_scope" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"current_version_id" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "dossier_document_versions" (
	"id" text PRIMARY KEY NOT NULL,
	"dossier_id" text NOT NULL,
	"document_id" text,
	"asset_id" text,
	"folder_id" text,
	"relative_path" text NOT NULL,
	"extra_paths" text[] DEFAULT '{}'::text[] NOT NULL,
	"filename" text NOT NULL,
	"mime_type" text NOT NULL,
	"size_bytes" integer DEFAULT 0 NOT NULL,
	"sha256" text DEFAULT '' NOT NULL,
	"revision" text,
	"issue_date" date,
	"doc_status" text,
	"approver" text,
	"doc_control" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"read_state" "dossier_read_state" DEFAULT 'pending' NOT NULL,
	"read_error" text,
	"uploaded_by" text NOT NULL,
	"uploaded_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "dossier_slot_assignments" (
	"id" text PRIMARY KEY NOT NULL,
	"dossier_id" text NOT NULL,
	"version_id" text NOT NULL,
	"slot_key" text NOT NULL,
	"section_anchor" text,
	"confidence" real DEFAULT 0 NOT NULL,
	"method" "dossier_assignment_method" NOT NULL,
	"evidence_quote" text DEFAULT '' NOT NULL,
	"state" "dossier_assignment_state" NOT NULL,
	"confirmed_by" text,
	"confirmed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "dossier_slot_status" (
	"dossier_id" text NOT NULL,
	"slot_key" text NOT NULL,
	"state" "dossier_slot_state" NOT NULL,
	"reason" text DEFAULT '' NOT NULL,
	"set_by" text NOT NULL,
	"set_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "dossier_slot_status_dossier_id_slot_key_pk" PRIMARY KEY("dossier_id","slot_key")
);
--> statement-breakpoint
CREATE TABLE "dossier_doc_number_patterns" (
	"id" text PRIMARY KEY NOT NULL,
	"dossier_id" text NOT NULL,
	"pattern" text NOT NULL,
	"slot_key" text NOT NULL,
	"learned_from_version_id" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "dossiers" ADD CONSTRAINT "dossiers_holder_report_id_reports_id_fk" FOREIGN KEY ("holder_report_id") REFERENCES "public"."reports"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "dossier_access" ADD CONSTRAINT "dossier_access_dossier_id_dossiers_id_fk" FOREIGN KEY ("dossier_id") REFERENCES "public"."dossiers"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "dossier_folders" ADD CONSTRAINT "dossier_folders_dossier_id_dossiers_id_fk" FOREIGN KEY ("dossier_id") REFERENCES "public"."dossiers"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "dossier_folders" ADD CONSTRAINT "dossier_folders_parent_id_dossier_folders_id_fk" FOREIGN KEY ("parent_id") REFERENCES "public"."dossier_folders"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "dossier_documents" ADD CONSTRAINT "dossier_documents_dossier_id_dossiers_id_fk" FOREIGN KEY ("dossier_id") REFERENCES "public"."dossiers"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "dossier_document_versions" ADD CONSTRAINT "dossier_document_versions_dossier_id_dossiers_id_fk" FOREIGN KEY ("dossier_id") REFERENCES "public"."dossiers"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "dossier_document_versions" ADD CONSTRAINT "dossier_document_versions_document_id_dossier_documents_id_fk" FOREIGN KEY ("document_id") REFERENCES "public"."dossier_documents"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "dossier_document_versions" ADD CONSTRAINT "dossier_document_versions_asset_id_attachment_assets_id_fk" FOREIGN KEY ("asset_id") REFERENCES "public"."attachment_assets"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "dossier_document_versions" ADD CONSTRAINT "dossier_document_versions_folder_id_dossier_folders_id_fk" FOREIGN KEY ("folder_id") REFERENCES "public"."dossier_folders"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "dossier_slot_assignments" ADD CONSTRAINT "dossier_slot_assignments_dossier_id_dossiers_id_fk" FOREIGN KEY ("dossier_id") REFERENCES "public"."dossiers"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "dossier_slot_assignments" ADD CONSTRAINT "dossier_slot_assignments_version_id_dossier_document_versions_id_fk" FOREIGN KEY ("version_id") REFERENCES "public"."dossier_document_versions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "dossier_slot_status" ADD CONSTRAINT "dossier_slot_status_dossier_id_dossiers_id_fk" FOREIGN KEY ("dossier_id") REFERENCES "public"."dossiers"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "dossier_doc_number_patterns" ADD CONSTRAINT "dossier_doc_number_patterns_dossier_id_dossiers_id_fk" FOREIGN KEY ("dossier_id") REFERENCES "public"."dossiers"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "dossiers_owner_idx" ON "dossiers" USING btree ("owner_id","deleted_at");--> statement-breakpoint
CREATE INDEX "dossier_access_user_idx" ON "dossier_access" USING btree ("user_id");--> statement-breakpoint
CREATE UNIQUE INDEX "dossier_folders_sibling_unique" ON "dossier_folders" USING btree ("dossier_id",coalesce("parent_id", ''),"name");--> statement-breakpoint
CREATE UNIQUE INDEX "dossier_documents_doc_number_unique" ON "dossier_documents" USING btree ("dossier_id","doc_number") WHERE "dossier_documents"."doc_number" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "dossier_document_versions_dossier_idx" ON "dossier_document_versions" USING btree ("dossier_id","deleted_at");--> statement-breakpoint
CREATE INDEX "dossier_document_versions_document_idx" ON "dossier_document_versions" USING btree ("document_id");--> statement-breakpoint
CREATE INDEX "dossier_document_versions_asset_idx" ON "dossier_document_versions" USING btree ("asset_id");--> statement-breakpoint
CREATE INDEX "dossier_document_versions_sha_idx" ON "dossier_document_versions" USING btree ("dossier_id","sha256");--> statement-breakpoint
CREATE UNIQUE INDEX "dossier_slot_assignments_version_slot_unique" ON "dossier_slot_assignments" USING btree ("version_id","slot_key",coalesce("section_anchor", ''));--> statement-breakpoint
CREATE INDEX "dossier_slot_assignments_dossier_slot_idx" ON "dossier_slot_assignments" USING btree ("dossier_id","slot_key");--> statement-breakpoint
CREATE UNIQUE INDEX "dossier_doc_number_patterns_unique" ON "dossier_doc_number_patterns" USING btree ("dossier_id","pattern","slot_key");
