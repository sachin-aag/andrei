/**
 * Free-tier AI run quota enforcement.
 *
 * Tracks monthly AI runs for free-tier users and enforces limits.
 * Standard-tier users bypass quota checks (they use the existing budget system).
 */

import { and, eq, sql } from "drizzle-orm";
import { db } from "@/db";
import { monthlyAiRuns, workspaceUsers } from "@/db/schema";
import { createId } from "@paralleldrive/cuid2";
import { isAiBudgetTrackingSkipped } from "@/lib/ai/usage/enforcement";

export class FreeTierQuotaExceededError extends Error {
  constructor(
    public readonly monthlyLimit: number,
    public readonly currentCount: number
  ) {
    super(
      `Monthly AI run limit reached (${currentCount}/${monthlyLimit}). ` +
        `Your quota resets at the start of each month.`
    );
    this.name = "FreeTierQuotaExceededError";
  }
}

export function isFreeTierQuotaExceededError(err: unknown): err is FreeTierQuotaExceededError {
  return err instanceof FreeTierQuotaExceededError;
}

/**
 * Get the current year-month string in YYYY-MM format.
 */
function getCurrentYearMonth(): string {
  const now = new Date();
  const year = now.getUTCFullYear();
  const month = String(now.getUTCMonth() + 1).padStart(2, "0");
  return `${year}-${month}`;
}

/**
 * Get the monthly AI run count for a user in the current month.
 */
export async function getMonthlyAiRunCount(userId: string): Promise<number> {
  const yearMonth = getCurrentYearMonth();

  const result = await db
    .select({ count: sql<number>`COALESCE(${monthlyAiRuns.runCount}, 0)` })
    .from(monthlyAiRuns)
    .where(
      and(
        eq(monthlyAiRuns.userId, userId),
        eq(monthlyAiRuns.yearMonth, yearMonth)
      )
    );

  return Number(result[0]?.count ?? 0);
}

/**
 * Get the user's account tier and quota information.
 */
export async function getUserQuotaInfo(userId: string): Promise<{
  accountTier: "standard" | "free";
  monthlyRunLimit: number | null;
  currentMonthRuns: number;
  quotaRemaining: number | null;
}> {
  const user = await db.query.workspaceUsers.findFirst({
    where: eq(workspaceUsers.id, userId),
    columns: {
      accountTier: true,
      monthlyRunLimit: true,
    },
  });

  if (!user) {
    throw new Error("User not found");
  }

  const accountTier = user.accountTier ?? "standard";
  const monthlyRunLimit = user.monthlyRunLimit;

  if (accountTier === "standard" || !monthlyRunLimit) {
    return {
      accountTier,
      monthlyRunLimit,
      currentMonthRuns: 0,
      quotaRemaining: null,
    };
  }

  const currentMonthRuns = await getMonthlyAiRunCount(userId);
  const quotaRemaining = Math.max(0, monthlyRunLimit - currentMonthRuns);

  return {
    accountTier,
    monthlyRunLimit,
    currentMonthRuns,
    quotaRemaining,
  };
}

/**
 * Assert that the user has available AI run quota.
 * No-op for standard-tier users.
 * Throws FreeTierQuotaExceededError if free-tier user has exceeded quota.
 */
export async function assertFreeTierQuotaAvailable(userId: string): Promise<void> {
  // Skip in test/stub modes
  if (isAiBudgetTrackingSkipped()) return;

  const user = await db.query.workspaceUsers.findFirst({
    where: eq(workspaceUsers.id, userId),
    columns: {
      accountTier: true,
      monthlyRunLimit: true,
    },
  });

  if (!user) return;

  // Standard tier users bypass quota checks
  if (user.accountTier !== "free" || !user.monthlyRunLimit) {
    return;
  }

  const currentCount = await getMonthlyAiRunCount(userId);

  if (currentCount >= user.monthlyRunLimit) {
    throw new FreeTierQuotaExceededError(user.monthlyRunLimit, currentCount);
  }
}

/**
 * Record an AI run for a user.
 * Increments the monthly counter for free-tier users.
 * No-op for standard-tier users (they use the existing budget system).
 */
export async function recordAiRun(userId: string): Promise<void> {
  // Skip in test/stub modes
  if (isAiBudgetTrackingSkipped()) return;

  const user = await db.query.workspaceUsers.findFirst({
    where: eq(workspaceUsers.id, userId),
    columns: {
      accountTier: true,
      monthlyRunLimit: true,
    },
  });

  // Only track for free-tier users with quota
  if (!user || user.accountTier !== "free" || !user.monthlyRunLimit) {
    return;
  }

  const yearMonth = getCurrentYearMonth();

  // Upsert the monthly counter
  await db
    .insert(monthlyAiRuns)
    .values({
      id: createId(),
      userId,
      yearMonth,
      runCount: 1,
    })
    .onConflictDoUpdate({
      target: [monthlyAiRuns.userId, monthlyAiRuns.yearMonth],
      set: {
        runCount: sql`${monthlyAiRuns.runCount} + 1`,
        updatedAt: new Date(),
      },
    });
}
