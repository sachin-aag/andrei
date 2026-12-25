/**
 * POST /api/signup/verify - Email verification for free-tier signup
 *
 * Gate: ENABLE_FREE_SIGNUP=true (defaults to false)
 * Returns 404 when disabled.
 */

import { NextResponse } from "next/server";
import { z } from "zod";
import { isFreeTierSignupEnabled } from "@/lib/signup/config";
import { verifySignupToken } from "@/lib/signup/signup-service";

const verifySchema = z.object({
  token: z.string().min(1),
});

export async function POST(req: Request) {
  // Gate: return 404 if free signup is disabled
  if (!isFreeTierSignupEnabled()) {
    return new NextResponse(null, { status: 404 });
  }

  try {
    const body = await req.json().catch(() => ({}));
    const parsed = verifySchema.safeParse(body);

    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid verification token" }, { status: 400 });
    }

    const result = await verifySignupToken(parsed.data.token);

    if (!result.success) {
      return NextResponse.json({ error: result.error }, { status: 400 });
    }

    return NextResponse.json({
      success: true,
      message: "Your email has been verified. You can now sign in.",
      email: result.email,
    });
  } catch (error) {
    console.error("Verification error:", error);
    return NextResponse.json(
      { error: "An unexpected error occurred. Please try again." },
      { status: 500 }
    );
  }
}
