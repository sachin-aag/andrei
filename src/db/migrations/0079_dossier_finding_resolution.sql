ALTER TYPE "public"."audit_action" ADD VALUE IF NOT EXISTS 'dossier_finding_resolved';--> statement-breakpoint
ALTER TABLE "dossier_findings" ADD COLUMN "resolution" jsonb;--> statement-breakpoint
DROP INDEX IF EXISTS "dossier_staged_fixes_finding_unique";--> statement-breakpoint
CREATE UNIQUE INDEX "dossier_staged_fixes_finding_version_unique" ON "dossier_staged_fixes" USING btree ("finding_id","version_id");