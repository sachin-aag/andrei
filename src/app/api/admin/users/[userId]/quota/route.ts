import { eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { db } from "@/db";
import { workspaceUsers } from "@/db/schema";
import { getCurrentUser } from "@/lib/auth/session";
import { getUserCurrentMonthAiRuns } from "@/lib/admin/users";

async function requireAdmin() {
  const user = await getCurrentUser();
  if (!user) {
    return {
      user: null,
      response: NextResponse.json({ error: "Unauthorized" }, { status: 401 }),
    };
  }
  if (user.role !== "admin") {
    return {
      user: null,
      response: NextResponse.json(
        { error: "Only admins can view user quotas" },
        { status: 403 }
      ),
    };
  }
  return { user, response: null };
}

export async function GET(
  _req: Request,
  { params }: { params: Promise<{ userId: string }> }
) {
  const { response } = await requireAdmin();
  if (response) return response;

  const { userId } = await params;

  const user = await db.query.workspaceUsers.findFirst({
    where: eq(workspaceUsers.id, userId),
    columns: {
      id: true,
      email: true,
      accountTier: true,
      monthlyRunLimit: true,
    },
  });

  if (!user) {
    return NextResponse.json({ error: "User not found" }, { status: 404 });
  }

  // Only return quota info for free-tier users
  if (user.accountTier !== "free") {
    return NextResponse.json({
      userId: user.id,
      email: user.email,
      accountTier: user.accountTier,
      hasQuota: false,
    });
  }

  const currentMonthRuns = await getUserCurrentMonthAiRuns(userId);

  return NextResponse.json({
    userId: user.id,
    email: user.email,
    accountTier: user.accountTier,
    hasQuota: true,
    monthlyRunLimit: user.monthlyRunLimit,
    currentMonthRuns,
    remaining: Math.max(0, (user.monthlyRunLimit ?? 0) - currentMonthRuns),
  });
}
