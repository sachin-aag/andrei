/**
 * POST /api/signup - Free-tier self-service signup
 *
 * Gate: ENABLE_FREE_SIGNUP=true (defaults to false)
 * Returns 404 when disabled.
 */

import { NextResponse } from "next/server";
import { headers } from "next/headers";
import { z } from "zod";
import { isFreeTierSignupEnabled, COUNTRY_CODES } from "@/lib/signup/config";
import {
  validateWorkEmail,
  emailValidationErrorMessage,
} from "@/lib/signup/email-validation";
import { verifyTurnstileToken } from "@/lib/signup/turnstile";
import { processSignup } from "@/lib/signup/signup-service";

const validCountryCodes = new Set<string>(COUNTRY_CODES.map((c) => c.code));

const signupSchema = z.object({
  email: z.string().email(),
  name: z.string().min(1).max(200),
  password: z.string().min(8),
  country: z.string().refine((val) => validCountryCodes.has(val.toUpperCase()), {
    message: "Invalid country code",
  }),
  company: z.string().max(200).optional(),
  regulatoryFocus: z.string().max(100).optional(),
  turnstileToken: z.string().optional(),
  consents: z.object({
    tos: z.literal(true),
    privacy: z.literal(true),
    ageAttestation: z.literal(true),
    aiTraining: z.literal(true),
    retentionNotice: z.literal(true),
  }),
});

export async function POST(req: Request) {
  // Gate: return 404 if free signup is disabled
  if (!isFreeTierSignupEnabled()) {
    return new NextResponse(null, { status: 404 });
  }

  try {
    const body = await req.json().catch(() => ({}));
    const parsed = signupSchema.safeParse(body);

    if (!parsed.success) {
      const errors = parsed.error.issues.map((e) => e.message).join(", ");
      return NextResponse.json({ error: `Invalid input: ${errors}` }, { status: 400 });
    }

    const { email, name, password, country, company, regulatoryFocus, turnstileToken } =
      parsed.data;
    // Consents are validated via schema (all must be true); recorded in processSignup

    // Validate work email
    const emailValidation = validateWorkEmail(email);
    if (!emailValidation.valid) {
      return NextResponse.json(
        { error: emailValidationErrorMessage(emailValidation.reason) },
        { status: 400 }
      );
    }

    // Get request metadata
    const headersList = await headers();
    const ipAddress =
      headersList.get("x-forwarded-for")?.split(",")[0]?.trim() ||
      headersList.get("x-real-ip") ||
      undefined;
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
      password,
      country,
      company,
      regulatoryFocus,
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
