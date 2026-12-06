ALTER TABLE "dossier_findings" ADD COLUMN "markets" text[] DEFAULT '{}'::text[] NOT NULL;
