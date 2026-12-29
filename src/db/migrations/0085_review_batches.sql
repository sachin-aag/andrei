-- Review batches table for durable workflow execution tracking.
-- Tracks batch runs of multiple review checks.
DO $$ BEGIN
  CREATE TYPE "public"."review_batch_status" AS ENUM('pending', 'running', 'completed', 'failed');
EXCEPTION
  WHEN duplicate_object THEN null;
END $$;--> statement-breakpoint

CREATE TABLE IF NOT EXISTS "review_batches" (
  "id" text PRIMARY KEY NOT NULL,
  "report_id" text NOT NULL,
  "status" "review_batch_status" DEFAULT 'pending' NOT NULL,
  "requested_check_ids" jsonb NOT NULL,
  "pending_check_ids" jsonb NOT NULL,
  "completed_check_ids" jsonb DEFAULT '[]'::jsonb NOT NULL,
  "failed_check_ids" jsonb DEFAULT '[]'::jsonb NOT NULL,
  "skipped_check_ids" jsonb DEFAULT '[]'::jsonb NOT NULL,
  "total_checks" integer DEFAULT 0 NOT NULL,
  "finished_checks" integer DEFAULT 0 NOT NULL,
  "created_by" text,
  "error" text,
  "started_at" timestamp with time zone,
  "finished_at" timestamp with time zone,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL
);--> statement-breakpoint

DO $$ BEGIN
  ALTER TABLE "review_batches" ADD CONSTRAINT "review_batches_report_id_reports_id_fk" FOREIGN KEY ("report_id") REFERENCES "public"."reports"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
  WHEN duplicate_object THEN null;
END $$;--> statement-breakpoint

CREATE INDEX IF NOT EXISTS "review_batches_report_created_idx" ON "review_batches" USING btree ("report_id", "created_at");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "review_batches_report_status_idx" ON "review_batches" USING btree ("report_id", "status");
