-- Additive phone column for free-tier signup.
-- Safe on fresh DBs (after 0083) and already-migrated Neon DBs (e.g. andrei-demo).
ALTER TABLE "signup_requests" ADD COLUMN IF NOT EXISTS "phone" text;--> statement-breakpoint
ALTER TABLE "free_tier_waitlist" ADD COLUMN IF NOT EXISTS "phone" text;--> statement-breakpoint
ALTER TABLE "workspace_users" ADD COLUMN IF NOT EXISTS "phone" text;
