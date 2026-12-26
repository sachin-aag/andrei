import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const migrationsDir = path.join(process.cwd(), "src/db/migrations");
const journalPath = path.join(migrationsDir, "meta/_journal.json");

type Journal = {
  entries: { idx: number; tag: string; when: number }[];
};

function readJournal(): Journal {
  return JSON.parse(fs.readFileSync(journalPath, "utf8")) as Journal;
}

describe("drizzle journal SQL files", () => {
  it("every journal tag has a matching SQL file on disk", () => {
    const journal = readJournal();
    const missing = journal.entries
      .filter(
        (entry) => !fs.existsSync(path.join(migrationsDir, `${entry.tag}.sql`))
      )
      .map((entry) => entry.tag);
    expect(missing).toEqual([]);
  });

  it("journal idx values are unique and strictly increasing", () => {
    const idxs = readJournal().entries.map((entry) => entry.idx);
    expect(idxs).toEqual([...idxs].sort((a, b) => a - b));
    expect(new Set(idxs).size).toBe(idxs.length);
  });
});

describe("0083 reconciles free-tier schema with schema.ts", () => {
  it("is journaled after 0082 and creates schema.ts column names", () => {
    const journal = readJournal();
    const prev = journal.entries.find((entry) => entry.tag === "0082_free_tier_signup");
    const next = journal.entries.find(
      (entry) => entry.tag === "0083_reconcile_free_tier_schema"
    );
    expect(prev).toBeDefined();
    expect(next).toBeDefined();
    expect(next!.idx).toBe(prev!.idx + 1);
    expect(next!.when).toBeGreaterThan(prev!.when);

    const sql = fs.readFileSync(
      path.join(migrationsDir, "0083_reconcile_free_tier_schema.sql"),
      "utf8"
    );

    expect(sql).toContain("verification_token_expires_at");
    expect(sql).toContain("verification_token_hash");
    expect(sql).toContain("pending_verification");
    expect(sql).toContain("consent_version");
    expect(sql).toContain('"country" text NOT NULL');
    expect(sql).toContain("signup_country");
    expect(sql).toContain("monthly_ai_runs_user_year_month_unique");
    expect(sql).toContain("workspace_users_account_tier_idx");
    expect(sql).toContain("ADD COLUMN IF NOT EXISTS");
    expect(sql).not.toContain("ALTER TABLE \"workspace_users\" DROP");
  });
});

describe("0084 adds signup phone columns", () => {
  it("is journaled after 0083 and is additive IF NOT EXISTS", () => {
    const journal = readJournal();
    const prev = journal.entries.find(
      (entry) => entry.tag === "0083_reconcile_free_tier_schema"
    );
    const next = journal.entries.find((entry) => entry.tag === "0084_signup_phone");
    expect(prev).toBeDefined();
    expect(next).toBeDefined();
    expect(next!.idx).toBe(prev!.idx + 1);
    expect(next!.when).toBeGreaterThan(prev!.when);

    const sql = fs.readFileSync(
      path.join(migrationsDir, "0084_signup_phone.sql"),
      "utf8"
    );
    expect(sql).toContain(
      'ALTER TABLE "signup_requests" ADD COLUMN IF NOT EXISTS "phone" text'
    );
    expect(sql).toContain(
      'ALTER TABLE "free_tier_waitlist" ADD COLUMN IF NOT EXISTS "phone" text'
    );
    expect(sql).toContain(
      'ALTER TABLE "workspace_users" ADD COLUMN IF NOT EXISTS "phone" text'
    );
    expect(sql).not.toContain("DROP");
  });
});
