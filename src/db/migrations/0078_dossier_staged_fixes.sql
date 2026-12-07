ALTER TYPE "public"."audit_action" ADD VALUE IF NOT EXISTS 'dossier_fix_staged';--> statement-breakpoint
ALTER TYPE "public"."audit_action" ADD VALUE IF NOT EXISTS 'dossier_fix_removed';--> statement-breakpoint
CREATE TABLE "dossier_staged_fixes" (
	"id" text PRIMARY KEY NOT NULL,
	"dossier_id" text NOT NULL,
	"finding_id" text NOT NULL,
	"fingerprint" text NOT NULL,
	"check_id" text NOT NULL,
	"title" text NOT NULL,
	"version_id" text NOT NULL,
	"method" text NOT NULL,
	"edits" jsonb NOT NULL,
	"references" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"created_by" text NOT NULL,
	"created_by_name" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "dossier_staged_fixes" ADD CONSTRAINT "dossier_staged_fixes_dossier_id_dossiers_id_fk" FOREIGN KEY ("dossier_id") REFERENCES "public"."dossiers"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "dossier_staged_fixes" ADD CONSTRAINT "dossier_staged_fixes_finding_id_dossier_findings_id_fk" FOREIGN KEY ("finding_id") REFERENCES "public"."dossier_findings"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "dossier_staged_fixes" ADD CONSTRAINT "dossier_staged_fixes_version_id_dossier_document_versions_id_fk" FOREIGN KEY ("version_id") REFERENCES "public"."dossier_document_versions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "dossier_staged_fixes_version_idx" ON "dossier_staged_fixes" USING btree ("version_id");--> statement-breakpoint
CREATE UNIQUE INDEX "dossier_staged_fixes_finding_unique" ON "dossier_staged_fixes" USING btree ("finding_id");
