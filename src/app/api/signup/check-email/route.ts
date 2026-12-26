/**
 * POST /api/signup/check-email — live work-email + already-registered check.
 *
 * Gate: ENABLE_FREE_SIGNUP=true (defaults to false)
 * Returns 404 when disabled. Per-IP rate limited to blunt enumeration.
 */

import { NextResponse } from "next/server";
import { headers } from "next/headers";
import { isFreeTierSignupEnabled } from "@/lib/signup/config";
import {
  emailValidationErrorMessage,
  validateWorkEmail,
} from "@/lib/signup/email-validation";
import {
  consumeIpRateLimit,
  SIGNUP_CHECK_EMAIL_RATE_LIMIT,
  SIGNUP_CHECK_EMAIL_WINDOW_MS,
} from "@/lib/signup/ip-rate-limit";
import { clientIpFromHeaders } from "@/lib/signup/request-ip";
import {
  lookupSignupEmail,
  type SignupEmailLookup,
} from "@/lib/signup/signup-service";

export function signupEmailUnavailableMessage(
  status: Exclude<SignupEmailLookup["status"], "available">
): string {
  switch (status) {
    case "registered":
      return "This email is already registered. Sign in instead.";
    case "pending_verification":
      return "A signup is already in progress for this email. Check your inbox for a verification link.";
    case "waitlist":
      return "This email is already on our waitlist.";
    default: {
      const exhaustive: never = status;
      return exhaustive;
    }
  }
}

export async function POST(req: Request) {
  if (!isFreeTierSignupEnabled()) {
    return new NextResponse(null, { status: 404 });
  }

  const headersList = await headers();
  const ip = clientIpFromHeaders(headersList) ?? "unknown";
  const limited = consumeIpRateLimit({
    key: `signup-check-email:${ip}`,
    limit: SIGNUP_CHECK_EMAIL_RATE_LIMIT,
    windowMs: SIGNUP_CHECK_EMAIL_WINDOW_MS,
  });
  if (!limited.allowed) {
    return NextResponse.json(
      { error: "Too many requests. Please try again shortly." },
      {
        status: 429,
        headers: { "Retry-After": String(limited.retryAfterSeconds) },
      }
    );
  }

  try {
    const body = await req.json().catch(() => ({}));
    const email = typeof body?.email === "string" ? body.email : "";
    const work = validateWorkEmail(email);
    if (!work.valid) {
      return NextResponse.json({
        available: false,
        reason: work.reason,
        error: emailValidationErrorMessage(work.reason),
      });
    }

    const lookup = await lookupSignupEmail(email);
    if (lookup.status === "available") {
      return NextResponse.json({ available: true });
    }

    return NextResponse.json({
      available: false,
      reason: lookup.status,
      error: signupEmailUnavailableMessage(lookup.status),
    });
  } catch (error) {
    console.error("Signup email check error:", error);
    return NextResponse.json(
      { error: "Could not check this email. Please try again." },
      { status: 500 }
    );
  }
}
