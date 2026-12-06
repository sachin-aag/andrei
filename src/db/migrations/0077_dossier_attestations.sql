ALTER TYPE "public"."audit_action" ADD VALUE IF NOT EXISTS 'dossier_snapshot_attested';--> statement-breakpoint
ALTER TYPE "public"."audit_action" ADD VALUE IF NOT EXISTS 'dossier_report_exported';--> statement-breakpoint
ALTER TYPE "public"."audit_action" ADD VALUE IF NOT EXISTS 'dossier_patch_generated';--> statement-breakpoint
CREATE TABLE "dossier_attestations" (
	"id" text PRIMARY KEY NOT NULL,
	"dossier_id" text NOT NULL,
	"snapshot_id" text NOT NULL,
	"signer_id" text NOT NULL,
	"signer_name" text NOT NULL,
	"meaning" text DEFAULT 'reviewed' NOT NULL,
	"statement" text NOT NULL,
	"content_hash" text NOT NULL,
	"finding_counts" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"auth_method" text DEFAULT 'password' NOT NULL,
	"audit_event_id" text NOT NULL,
	"signed_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "dossier_attestations" ADD CONSTRAINT "dossier_attestations_dossier_id_dossiers_id_fk" FOREIGN KEY ("dossier_id") REFERENCES "public"."dossiers"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "dossier_attestations" ADD CONSTRAINT "dossier_attestations_snapshot_id_dossier_snapshots_id_fk" FOREIGN KEY ("snapshot_id") REFERENCES "public"."dossier_snapshots"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "dossier_attestations_snapshot_idx" ON "dossier_attestations" USING btree ("snapshot_id");
