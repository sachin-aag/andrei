-- Free-tier signup infrastructure (Phase 2)
-- Gate: ENABLE_FREE_SIGNUP=true (defaults to false)

-- New enums
CREATE TYPE "public"."account_tier" AS ENUM('standard', 'free');
CREATE TYPE "public"."signup_request_status" AS ENUM('pending_verification', 'verified', 'expired');

-- Add free-tier columns to workspace_users
ALTER TABLE "workspace_users" ADD COLUMN "account_tier" "account_tier" DEFAULT 'standard' NOT NULL;
ALTER TABLE "workspace_users" ADD COLUMN "monthly_run_limit" integer;
ALTER TABLE "workspace_users" ADD COLUMN "signup_country" text;
ALTER TABLE "workspace_users" ADD COLUMN "company" text;
ALTER TABLE "workspace_users" ADD COLUMN "regulatory_focus" text;

-- Index on account_tier for quota enforcement queries
CREATE INDEX "workspace_users_account_tier_idx" ON "workspace_users" USING btree ("account_tier");

-- EU/EEA signup waitlist (requires manual onboarding for GDPR compliance)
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
);

CREATE INDEX "free_tier_waitlist_email_idx" ON "free_tier_waitlist" USING btree ("email");
CREATE INDEX "free_tier_waitlist_created_at_idx" ON "free_tier_waitlist" USING btree ("created_at");

-- Non-EU/EEA signup requests (email verification required)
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
);

CREATE INDEX "signup_requests_email_idx" ON "signup_requests" USING btree ("email");
CREATE INDEX "signup_requests_token_hash_idx" ON "signup_requests" USING btree ("verification_token_hash");
CREATE INDEX "signup_requests_status_idx" ON "signup_requests" USING btree ("status");
CREATE INDEX "signup_requests_created_at_idx" ON "signup_requests" USING btree ("created_at");

-- Consent audit log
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
);

CREATE INDEX "user_consents_user_id_idx" ON "user_consents" USING btree ("user_id");
CREATE INDEX "user_consents_email_idx" ON "user_consents" USING btree ("email");
CREATE INDEX "user_consents_type_idx" ON "user_consents" USING btree ("consent_type");
CREATE INDEX "user_consents_created_at_idx" ON "user_consents" USING btree ("created_at");

-- Monthly AI run tracking for free-tier quota enforcement
CREATE TABLE "monthly_ai_runs" (
  "id" text PRIMARY KEY NOT NULL,
  "user_id" text NOT NULL REFERENCES "workspace_users"("id") ON DELETE CASCADE,
  "year_month" text NOT NULL,
  "run_count" integer DEFAULT 0 NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE UNIQUE INDEX "monthly_ai_runs_user_year_month_unique" ON "monthly_ai_runs" USING btree ("user_id", "year_month");
CREATE INDEX "monthly_ai_runs_user_id_idx" ON "monthly_ai_runs" USING btree ("user_id");
