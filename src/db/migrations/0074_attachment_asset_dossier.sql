ALTER TABLE "attachment_assets" ADD COLUMN "dossier_id" text;--> statement-breakpoint
CREATE INDEX "attachment_assets_dossier_idx" ON "attachment_assets" USING btree ("dossier_id");
