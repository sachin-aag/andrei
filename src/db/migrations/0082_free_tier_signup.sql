-- Free tier signup tables and account tier enum
-- Phase 2 (2A-2E): Self-serve signup, verification, consent, quota, bot protection

-- Account tier enum for workspace_users
DO $$ BEGIN
  CREATE TYPE "public"."account_tier" AS ENUM('standard', 'free');
EXCEPTION
  WHEN duplicate_object THEN null;
END $$;

-- Signup request status enum
DO $$ BEGIN
  CREATE TYPE "public"."signup_request_status" AS ENUM('pending', 'verified', 'expired', 'rejected');
EXCEPTION
  WHEN duplicate_object THEN null;
END $$;

-- Consent type enum
DO $$ BEGIN
  CREATE TYPE "public"."consent_type" AS ENUM('tos_acceptance', 'privacy_policy_acceptance', 'business_use_18plus', 'no_ai_training_no_phi', 'data_retention_notice');
EXCEPTION
  WHEN duplicate_object THEN null;
END $$;

-- Free tier waitlist for EU/EEA users
CREATE TABLE IF NOT EXISTS "free_tier_waitlist" (
  "id" text PRIMARY KEY NOT NULL,
  "email" text NOT NULL,
  "country_code" varchar(2) NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "ip_hash" text,
  "user_agent" text
);

CREATE UNIQUE INDEX IF NOT EXISTS "free_tier_waitlist_email_idx" ON "free_tier_waitlist" USING btree ("email");
CREATE INDEX IF NOT EXISTS "free_tier_waitlist_country_idx" ON "free_tier_waitlist" USING btree ("country_code");
CREATE INDEX IF NOT EXISTS "free_tier_waitlist_created_at_idx" ON "free_tier_waitlist" USING btree ("created_at");

-- Signup requests for email verification
CREATE TABLE IF NOT EXISTS "signup_requests" (
  "id" text PRIMARY KEY NOT NULL,
  "email" text NOT NULL,
  "name" text NOT NULL,
  "country_code" varchar(2) NOT NULL,
  "token_hash" text NOT NULL,
  "status" "signup_request_status" DEFAULT 'pending' NOT NULL,
  "expires_at" timestamp with time zone NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "verified_at" timestamp with time zone,
  "ip_hash" text,
  "user_agent" text
);

CREATE INDEX IF NOT EXISTS "signup_requests_email_idx" ON "signup_requests" USING btree ("email");
CREATE UNIQUE INDEX IF NOT EXISTS "signup_requests_token_hash_idx" ON "signup_requests" USING btree ("token_hash");
CREATE INDEX IF NOT EXISTS "signup_requests_status_idx" ON "signup_requests" USING btree ("status");
CREATE INDEX IF NOT EXISTS "signup_requests_expires_at_idx" ON "signup_requests" USING btree ("expires_at");

-- User consents for compliance tracking
CREATE TABLE IF NOT EXISTS "user_consents" (
  "id" text PRIMARY KEY NOT NULL,
  "user_id" text NOT NULL,
  "consent_type" "consent_type" NOT NULL,
  "granted" boolean DEFAULT true NOT NULL,
  "version" text NOT NULL,
  "granted_at" timestamp with time zone DEFAULT now() NOT NULL,
  "ip_hash" text
);

CREATE INDEX IF NOT EXISTS "user_consents_user_id_idx" ON "user_consents" USING btree ("user_id");
CREATE INDEX IF NOT EXISTS "user_consents_type_idx" ON "user_consents" USING btree ("consent_type");
CREATE UNIQUE INDEX IF NOT EXISTS "user_consents_user_type_version_idx" ON "user_consents" USING btree ("user_id", "consent_type", "version");

DO $$ BEGIN
  ALTER TABLE "user_consents" ADD CONSTRAINT "user_consents_user_id_workspace_users_id_fk" 
    FOREIGN KEY ("user_id") REFERENCES "public"."workspace_users"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
  WHEN duplicate_object THEN null;
END $$;

-- Monthly AI run tracking for quota enforcement
CREATE TABLE IF NOT EXISTS "monthly_ai_runs" (
  "id" text PRIMARY KEY NOT NULL,
  "user_id" text NOT NULL,
  "year_month" text NOT NULL,
  "run_count" integer DEFAULT 0 NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE INDEX IF NOT EXISTS "monthly_ai_runs_user_id_idx" ON "monthly_ai_runs" USING btree ("user_id");
CREATE UNIQUE INDEX IF NOT EXISTS "monthly_ai_runs_user_year_month_idx" ON "monthly_ai_runs" USING btree ("user_id", "year_month");

DO $$ BEGIN
  ALTER TABLE "monthly_ai_runs" ADD CONSTRAINT "monthly_ai_runs_user_id_workspace_users_id_fk" 
    FOREIGN KEY ("user_id") REFERENCES "public"."workspace_users"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
  WHEN duplicate_object THEN null;
END $$;

-- Add account_tier and monthly_run_limit columns to workspace_users
ALTER TABLE "workspace_users" ADD COLUMN IF NOT EXISTS "account_tier" "account_tier" DEFAULT 'standard' NOT NULL;
ALTER TABLE "workspace_users" ADD COLUMN IF NOT EXISTS "monthly_run_limit" integer;
