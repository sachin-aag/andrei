-- Reconcile 0082_free_tier_signup.sql with src/db/schema.ts.
--
-- 0082 already ran on preview DBs (e.g. andrei-demo Neon) and created
-- signup_requests / free_tier_waitlist / user_consents / monthly_ai_runs
-- plus signup_request_status / consent_type enums with older names
-- (expires_at, token_hash, country_code, pending, …). Those four tables
-- have no production data and are dropped/recreated to match schema.ts.
-- workspace_users changes are strictly additive (ADD COLUMN IF NOT EXISTS).
--
-- Safe on:
--   * a DB where 0082 already applied (legacy columns/enums)
--   * a fresh DB that just ran 0082
--   * a second apply (idempotent DROP IF EXISTS + CREATE)

DROP TABLE IF EXISTS "user_consents" CASCADE;--> statement-breakpoint
DROP TABLE IF EXISTS "monthly_ai_runs" CASCADE;--> statement-breakpoint
DROP TABLE IF EXISTS "signup_requests" CASCADE;--> statement-breakpoint
DROP TABLE IF EXISTS "free_tier_waitlist" CASCADE;--> statement-breakpoint
DROP TYPE IF EXISTS "public"."signup_request_status";--> statement-breakpoint
DROP TYPE IF EXISTS "public"."consent_type";--> statement-breakpoint
CREATE TYPE "public"."signup_request_status" AS ENUM('pending_verification', 'verified', 'expired');--> statement-breakpoint
CREATE TABLE "free_tier_waitlist" (
	"id" text PRIMARY KEY NOT NULL,
	"email" text NOT NULL,
	"name" text NOT NULL,
	"company" text,
	"country" text NOT NULL,
	"role" "user_role" DEFAULT 'engineer' NOT NULL,
	"regulatory_focus" text,
	"password_hash" text NOT NULL,
	"ip_hash" text,
	"user_agent" text,
	"tos_version" text NOT NULL,
	"privacy_version" text NOT NULL,
	"consented_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"processed_at" timestamp with time zone,
	"processed_by" text,
	"resulting_user_id" text
);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "free_tier_waitlist_email_idx" ON "free_tier_waitlist" USING btree ("email");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "free_tier_waitlist_created_at_idx" ON "free_tier_waitlist" USING btree ("created_at");--> statement-breakpoint
CREATE TABLE "signup_requests" (
	"id" text PRIMARY KEY NOT NULL,
	"email" text NOT NULL,
	"name" text NOT NULL,
	"company" text,
	"country" text NOT NULL,
	"role" "user_role" DEFAULT 'engineer' NOT NULL,
	"regulatory_focus" text,
	"password_hash" text NOT NULL,
	"ip_hash" text,
	"user_agent" text,
	"tos_version" text NOT NULL,
	"privacy_version" text NOT NULL,
	"consented_at" timestamp with time zone NOT NULL,
	"verification_token_hash" text NOT NULL,
	"verification_token_expires_at" timestamp with time zone NOT NULL,
	"status" "signup_request_status" DEFAULT 'pending_verification' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"verified_at" timestamp with time zone,
	"resulting_user_id" text
);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "signup_requests_email_idx" ON "signup_requests" USING btree ("email");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "signup_requests_token_hash_idx" ON "signup_requests" USING btree ("verification_token_hash");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "signup_requests_status_idx" ON "signup_requests" USING btree ("status");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "signup_requests_created_at_idx" ON "signup_requests" USING btree ("created_at");--> statement-breakpoint
CREATE TABLE "user_consents" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" text,
	"email" text NOT NULL,
	"consent_type" text NOT NULL,
	"consent_version" text NOT NULL,
	"granted" boolean NOT NULL,
	"ip_hash" text,
	"user_agent" text,
	"source" text DEFAULT 'signup' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "user_consents_user_id_idx" ON "user_consents" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "user_consents_email_idx" ON "user_consents" USING btree ("email");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "user_consents_type_idx" ON "user_consents" USING btree ("consent_type");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "user_consents_created_at_idx" ON "user_consents" USING btree ("created_at");--> statement-breakpoint
CREATE TABLE "monthly_ai_runs" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"year_month" text NOT NULL,
	"run_count" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "monthly_ai_runs_user_year_month_unique" ON "monthly_ai_runs" USING btree ("user_id","year_month");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "monthly_ai_runs_user_id_idx" ON "monthly_ai_runs" USING btree ("user_id");--> statement-breakpoint
DO $$ BEGIN
  ALTER TABLE "monthly_ai_runs" ADD CONSTRAINT "monthly_ai_runs_user_id_workspace_users_id_fk"
    FOREIGN KEY ("user_id") REFERENCES "public"."workspace_users"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
  WHEN duplicate_object THEN null;
END $$;--> statement-breakpoint
ALTER TABLE "workspace_users" ADD COLUMN IF NOT EXISTS "account_tier" "account_tier" DEFAULT 'standard' NOT NULL;--> statement-breakpoint
ALTER TABLE "workspace_users" ADD COLUMN IF NOT EXISTS "monthly_run_limit" integer;--> statement-breakpoint
ALTER TABLE "workspace_users" ADD COLUMN IF NOT EXISTS "signup_country" text;--> statement-breakpoint
ALTER TABLE "workspace_users" ADD COLUMN IF NOT EXISTS "company" text;--> statement-breakpoint
ALTER TABLE "workspace_users" ADD COLUMN IF NOT EXISTS "regulatory_focus" text;--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "workspace_users_account_tier_idx" ON "workspace_users" USING btree ("account_tier");
