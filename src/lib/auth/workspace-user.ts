import type { schema } from "@/db";
import type { UserRole } from "@/lib/auth/roles";

export type { UserRole } from "@/lib/auth/roles";

/** Account tier values: "standard" (paid) or "free" (community tier with quota). */
export type AccountTier = "standard" | "free";

export type WorkspaceUser = {
  id: string;
  name: string;
  email: string;
  role: UserRole;
  title: string;
  /** Account tier for free-tier functionality. Defaults to "paid" for existing users. */
  accountTier?: AccountTier;
  /** Monthly AI run limit. Only set for free-tier users. */
  monthlyRunLimit?: number | null;
};

export function rowToWorkspaceUser(
  row: typeof schema.workspaceUsers.$inferSelect
): WorkspaceUser {
  return {
    id: row.id,
    name: row.name,
    email: row.email,
    role: row.role,
    title: row.title,
    accountTier: row.accountTier,
    monthlyRunLimit: row.monthlyRunLimit,
  };
}
