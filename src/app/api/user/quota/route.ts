import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth/session";
import { getUserQuotaInfo } from "@/lib/signup";

/**
 * GET /api/user/quota
 *
 * Returns the current user's AI run quota information.
 * Only meaningful for free-tier users.
 */
export async function GET() {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  // Standard (paid) users have no quota
  const accountTier = user.accountTier ?? "standard";
  if (accountTier !== "free") {
    return NextResponse.json({
      accountTier,
      hasQuota: false,
    });
  }

  const quota = await getUserQuotaInfo(user.id);
  const isExceeded =
    quota.quotaRemaining !== null && quota.quotaRemaining <= 0;

  return NextResponse.json({
    accountTier: quota.accountTier,
    hasQuota: true,
    monthlyLimit: quota.monthlyRunLimit,
    currentCount: quota.currentMonthRuns,
    remaining: quota.quotaRemaining,
    isExceeded,
  });
}
