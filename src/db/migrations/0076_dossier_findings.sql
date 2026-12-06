ALTER TYPE "public"."ai_usage_feature" ADD VALUE IF NOT EXISTS 'dossier_checks';--> statement-breakpoint
ALTER TYPE "public"."audit_action" ADD VALUE IF NOT EXISTS 'dossier_snapshot_frozen';--> statement-breakpoint
ALTER TYPE "public"."audit_action" ADD VALUE IF NOT EXISTS 'dossier_finding_reviewed';--> statement-breakpoint
CREATE TYPE "public"."dossier_snapshot_status" AS ENUM('running', 'complete', 'failed');--> statement-breakpoint
CREATE TYPE "public"."dossier_finding_state" AS ENUM('open', 'confirmed', 'rejected', 'accepted_risk');--> statement-breakpoint
CREATE TABLE "dossier_snapshots" (
	"id" text PRIMARY KEY NOT NULL,
	"dossier_id" text NOT NULL,
	"seq" integer NOT NULL,
	"label" text NOT NULL,
	"status" "dossier_snapshot_status" DEFAULT 'running' NOT NULL,
	"error" text,
	"version_ids" text[] DEFAULT '{}'::text[] NOT NULL,
	"scope" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"rule_set_version" text NOT NULL,
	"catalogue_version" text NOT NULL,
	"prompt_versions" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"model_id" text,
	"check_runs" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"created_by" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"completed_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "dossier_findings" (
	"id" text PRIMARY KEY NOT NULL,
	"snapshot_id" text NOT NULL,
	"dossier_id" text NOT NULL,
	"check_id" text NOT NULL,
	"fingerprint" text NOT NULL,
	"severity" text NOT NULL,
	"kind" text NOT NULL,
	"method" text NOT NULL,
	"needs_expert" boolean DEFAULT false NOT NULL,
	"field_type" text NOT NULL,
	"subject_key" text NOT NULL,
	"title" text NOT NULL,
	"message" text NOT NULL,
	"reference_value" text,
	"citations" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"doc_numbers" text[] DEFAULT '{}'::text[] NOT NULL,
	"catalogue_refs" text[] DEFAULT '{}'::text[] NOT NULL,
	"state" "dossier_finding_state" DEFAULT 'open' NOT NULL,
	"reviewer_id" text,
	"reviewer_name" text,
	"review_note" text,
	"reviewed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "dossier_llm_cache" (
	"key" text PRIMARY KEY NOT NULL,
	"family" text NOT NULL,
	"prompt_version" text NOT NULL,
	"model_id" text NOT NULL,
	"output" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "dossier_snapshots" ADD CONSTRAINT "dossier_snapshots_dossier_id_dossiers_id_fk" FOREIGN KEY ("dossier_id") REFERENCES "public"."dossiers"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "dossier_findings" ADD CONSTRAINT "dossier_findings_snapshot_id_dossier_snapshots_id_fk" FOREIGN KEY ("snapshot_id") REFERENCES "public"."dossier_snapshots"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "dossier_findings" ADD CONSTRAINT "dossier_findings_dossier_id_dossiers_id_fk" FOREIGN KEY ("dossier_id") REFERENCES "public"."dossiers"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "dossier_snapshots_seq_unique" ON "dossier_snapshots" USING btree ("dossier_id","seq");--> statement-breakpoint
CREATE UNIQUE INDEX "dossier_findings_fingerprint_unique" ON "dossier_findings" USING btree ("snapshot_id","fingerprint");--> statement-breakpoint
CREATE INDEX "dossier_findings_dossier_idx" ON "dossier_findings" USING btree ("dossier_id","check_id");
