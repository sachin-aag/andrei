/**
 * POST /api/signup - Free-tier self-service signup
 *
 * Gate: ENABLE_FREE_SIGNUP=true (defaults to false)
 * Returns 404 when disabled.
 */

import { NextResponse } from "next/server";
import { headers } from "next/headers";
import { isFreeTierSignupEnabled } from "@/lib/signup/config";
import {
  validateWorkEmail,
  emailValidationErrorMessage,
} from "@/lib/signup/email-validation";
import { validatePhone, phoneValidationErrorMessage } from "@/lib/signup/phone-validation";
import { clientIpFromHeaders } from "@/lib/signup/request-ip";
import { signupBodySchema } from "@/lib/signup/schema";
import { verifyTurnstileToken } from "@/lib/signup/turnstile";
import { processSignup } from "@/lib/signup/signup-service";

export async function POST(req: Request) {
  // Gate: return 404 if free signup is disabled
  if (!isFreeTierSignupEnabled()) {
    return new NextResponse(null, { status: 404 });
  }

  try {
    const body = await req.json().catch(() => ({}));
    const parsed = signupBodySchema.safeParse(body);

    if (!parsed.success) {
      const errors = parsed.error.issues.map((e) => e.message).join(", ");
      return NextResponse.json({ error: `Invalid input: ${errors}` }, { status: 400 });
    }

    const {
      email,
      name,
      phone,
      password,
      country,
      company,
      regulatoryFocus,
      turnstileToken,
      consents,
    } = parsed.data;
    // `tos` is required by schema; optional `marketing` is recorded in processSignup

    // Validate work email
    const emailValidation = validateWorkEmail(email);
    if (!emailValidation.valid) {
      return NextResponse.json(
        { error: emailValidationErrorMessage(emailValidation.reason) },
        { status: 400 }
      );
    }

    const phoneValidation = validatePhone(phone);
    if (!phoneValidation.valid) {
      return NextResponse.json(
        { error: phoneValidationErrorMessage(phoneValidation.reason) },
        { status: 400 }
      );
    }

    // Get request metadata
    const headersList = await headers();
    const ipAddress = clientIpFromHeaders(headersList);
    const userAgent = headersList.get("user-agent") || undefined;

    // Verify Turnstile (skipped in dev if not configured)
    const turnstileResult = await verifyTurnstileToken(turnstileToken, ipAddress);
    if (!turnstileResult.success) {
      return NextResponse.json(
        { error: turnstileResult.error || "Bot verification failed" },
        { status: 400 }
      );
    }

    // Process signup
    const result = await processSignup({
      email,
      name,
      phone: phoneValidation.normalized,
      password,
      country,
      company,
      regulatoryFocus,
      marketing: consents.marketing,
      ipAddress,
      userAgent,
    });

    if (!result.success) {
      return NextResponse.json({ error: result.error }, { status: 400 });
    }

    if (result.type === "waitlist") {
      return NextResponse.json({
        success: true,
        message:
          "Thank you for your interest! Due to data protection regulations, accounts in your region require manual review. We will contact you shortly to complete your registration.",
        type: "waitlist",
      });
    }

    return NextResponse.json({
      success: true,
      message:
        "Please check your email for a verification link to complete your registration.",
      type: "verification_sent",
    });
  } catch (error) {
    console.error("Signup error:", error);
    return NextResponse.json(
      { error: "An unexpected error occurred. Please try again." },
      { status: 500 }
    );
  }
}
