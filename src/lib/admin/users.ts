import { asc, and, eq, sql } from "drizzle-orm";
import { db } from "@/db";
import { workspaceUsers, monthlyAiRuns } from "@/db/schema";
import type { UserRole } from "@/lib/auth/roles";
import type { AccountTier } from "@/lib/auth/workspace-user";

export type AdminUser = {
  id: string;
  name: string;
  email: string;
  role: UserRole;
  title: string;
  hasPassword: boolean;
  mustChangePassword: boolean;
  isActive: boolean;
  lockedAt: Date | null;
  deactivatedAt: Date | null;
  lastLoginAt: Date | null;
  accountTier: AccountTier;
  monthlyRunLimit: number | null;
};

export function adminUserFromRow(
  row: typeof workspaceUsers.$inferSelect
): AdminUser {
  return {
    id: row.id,
    name: row.name,
    email: row.email,
    role: row.role,
    title: row.title,
    hasPassword: row.passwordHash !== null,
    mustChangePassword: row.mustChangePassword,
    isActive: row.deactivatedAt == null,
    lockedAt: row.lockedAt,
    deactivatedAt: row.deactivatedAt,
    lastLoginAt: row.lastLoginAt,
    accountTier: row.accountTier ?? "standard",
    monthlyRunLimit: row.monthlyRunLimit,
  };
}

export async function listAdminUsers(): Promise<AdminUser[]> {
  const rows = await db.query.workspaceUsers.findMany({
    orderBy: [asc(workspaceUsers.name)],
  });
  return rows.map(adminUserFromRow);
}

export async function findWorkspaceUserByEmail(email: string) {
  return db.query.workspaceUsers.findFirst({
    where: (t, { eq }) => eq(t.email, email.toLowerCase()),
  });
}

/**
 * Get current year-month in YYYY-MM format.
 */
function getCurrentYearMonth(): string {
  const now = new Date();
  const year = now.getUTCFullYear();
  const month = String(now.getUTCMonth() + 1).padStart(2, "0");
  return `${year}-${month}`;
}

/**
 * Get a user's AI run count for the current month.
 */
export async function getUserCurrentMonthAiRuns(userId: string): Promise<number> {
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
