/**
 * Signup service for free-tier account creation.
 * Handles signup request creation, waitlist entries, consent logging, and verification emails.
 */

import { createHash, randomBytes } from "crypto";
import { createId } from "@paralleldrive/cuid2";
import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import {
  freeTierWaitlist,
  signupRequests,
  userConsents,
  workspaceUsers,
} from "@/db/schema";
import { hashPassword } from "@/lib/auth/password";
import { validatePasswordPolicy } from "@/lib/auth/password-policy";
import {
  CONSENT_VERSIONS,
  FREE_TIER_MONTHLY_RUN_LIMIT,
  SIGNUP_CONSENT_TYPES,
  VERIFICATION_TOKEN_EXPIRY_HOURS,
  isEuEeaCountry,
  type ConsentType,
} from "./config";
import { sendSignupVerificationEmail } from "./verification-email";
import { initialPasswordHistory } from "@/lib/auth/password-history";
import { getPasswordPolicy } from "@/lib/auth/password-policy";

export interface SignupRequest {
  email: string;
  name: string;
  phone: string;
  password: string;
  country: string;
  company?: string;
  regulatoryFocus?: string;
  /** Optional product-updates opt-in. Recorded in `user_consents` only when true. */
  marketing?: boolean;
  ipAddress?: string;
  userAgent?: string;
}

export type SignupEmailLookup =
  | { status: "available" }
  | { status: "registered" }
  | { status: "pending_verification" }
  | { status: "waitlist" };

export type SignupResult =
  | { success: true; type: "verification_sent"; email: string }
  | { success: true; type: "waitlist"; email: string }
  | { success: false; error: string };

/**
 * Hash an IP address for audit logging without storing raw IP.
 */
function hashIp(ip: string | undefined): string | null {
  if (!ip) return null;
  return createHash("sha256").update(ip).digest("hex").slice(0, 32);
}

/**
 * Generate a secure verification token and its hash.
 */
function generateVerificationToken(): { token: string; hash: string } {
  const token = randomBytes(32).toString("hex");
  const hash = createHash("sha256").update(token).digest("hex");
  return { token, hash };
}

/**
 * Look up whether a normalized email is free to sign up with.
 * Pending unverified requests only count while the verification token is live.
 */
export async function lookupSignupEmail(
  email: string
): Promise<SignupEmailLookup> {
  const lowerEmail = email.toLowerCase().trim();

  const existingUser = await db.query.workspaceUsers.findFirst({
    where: eq(workspaceUsers.email, lowerEmail),
    columns: { id: true },
  });
  if (existingUser) return { status: "registered" };

  const pendingRequest = await db.query.signupRequests.findFirst({
    where: and(
      eq(signupRequests.email, lowerEmail),
      eq(signupRequests.status, "pending_verification")
    ),
    columns: { id: true, verificationTokenExpiresAt: true },
  });
  if (
    pendingRequest &&
    pendingRequest.verificationTokenExpiresAt > new Date()
  ) {
    return { status: "pending_verification" };
  }

  const waitlistEntry = await db.query.freeTierWaitlist.findFirst({
    where: eq(freeTierWaitlist.email, lowerEmail),
    columns: { id: true, processedAt: true },
  });
  if (waitlistEntry && !waitlistEntry.processedAt) {
    return { status: "waitlist" };
  }

  return { status: "available" };
}

async function isEmailTaken(email: string): Promise<boolean> {
  const lookup = await lookupSignupEmail(email);
  return lookup.status !== "available";
}

/**
 * Record consent entries for a signup.
 * Always writes `tos`. Writes `marketing` only when the optional opt-in is on.
 * Rows are keyed by email so verification / later waitlist onboarding can
 * attach `userId` without extra columns on signup_requests or waitlist.
 */
async function recordConsents(
  email: string,
  ipHash: string | null,
  userAgent: string | undefined,
  consentedAt: Date,
  marketing: boolean
): Promise<void> {
  const consentTypes: ConsentType[] = [...SIGNUP_CONSENT_TYPES];
  if (marketing) {
    consentTypes.push("marketing");
  }

  const consentEntries: typeof userConsents.$inferInsert[] = consentTypes.map(
    (consentType) => ({
      id: createId(),
      email,
      consentType,
      consentVersion: CONSENT_VERSIONS[consentType],
      granted: true,
      ipHash,
      userAgent,
      source: "signup",
      createdAt: consentedAt,
    })
  );

  await db.insert(userConsents).values(consentEntries);
}

/**
 * Process a signup request.
 * Routes to waitlist (EU/EEA) or creates verification-pending signup (non-EU/EEA).
 */
export async function processSignup(request: SignupRequest): Promise<SignupResult> {
  const email = request.email.toLowerCase().trim();
  const name = request.name.trim();
  const phone = request.phone.trim();

  // Validate password
  const passwordValidation = validatePasswordPolicy(request.password);
  if (!passwordValidation.ok) {
    return { success: false, error: passwordValidation.errors.join(" ") };
  }

  // Check if email is already taken
  if (await isEmailTaken(email)) {
    return { success: false, error: "An account with this email already exists." };
  }

  const passwordHash = await hashPassword(request.password);
  const ipHash = hashIp(request.ipAddress);
  const consentedAt = new Date();
  const countryCode = request.country.toUpperCase();

  // Record consents (tos always; marketing only when opted in)
  await recordConsents(
    email,
    ipHash,
    request.userAgent,
    consentedAt,
    request.marketing === true
  );

  if (isEuEeaCountry(countryCode)) {
    // EU/EEA: Add to waitlist for manual onboarding
    await db.insert(freeTierWaitlist).values({
      id: createId(),
      email,
      name,
      phone,
      company: request.company,
      country: countryCode,
      role: "engineer",
      regulatoryFocus: request.regulatoryFocus,
      passwordHash,
      ipHash,
      userAgent: request.userAgent,
      tosVersion: CONSENT_VERSIONS.tos,
      privacyVersion: CONSENT_VERSIONS.privacy,
      consentedAt,
    });

    return { success: true, type: "waitlist", email };
  }

  // Non-EU/EEA: Create signup request with verification token
  const { token, hash } = generateVerificationToken();
  const expiresAt = new Date(Date.now() + VERIFICATION_TOKEN_EXPIRY_HOURS * 60 * 60 * 1000);

  await db.insert(signupRequests).values({
    id: createId(),
    email,
    name,
    phone,
    company: request.company,
    country: countryCode,
    role: "engineer",
    regulatoryFocus: request.regulatoryFocus,
    passwordHash,
    ipHash,
    userAgent: request.userAgent,
    tosVersion: CONSENT_VERSIONS.tos,
    privacyVersion: CONSENT_VERSIONS.privacy,
    consentedAt,
    verificationTokenHash: hash,
    verificationTokenExpiresAt: expiresAt,
    status: "pending_verification",
  });

  // Send verification email
  await sendSignupVerificationEmail(email, name, token);

  return { success: true, type: "verification_sent", email };
}

/**
 * Verify a signup request and create the user account.
 */
export async function verifySignupToken(token: string): Promise<
  | { success: true; userId: string; email: string }
  | { success: false; error: string }
> {
  const tokenHash = createHash("sha256").update(token).digest("hex");

  const request = await db.query.signupRequests.findFirst({
    where: eq(signupRequests.verificationTokenHash, tokenHash),
  });

  if (!request) {
    return { success: false, error: "Invalid or expired verification link." };
  }

  if (request.status !== "pending_verification") {
    return { success: false, error: "This verification link has already been used." };
  }

  if (request.verificationTokenExpiresAt < new Date()) {
    await db
      .update(signupRequests)
      .set({ status: "expired" })
      .where(eq(signupRequests.id, request.id));
    return { success: false, error: "This verification link has expired. Please sign up again." };
  }

  // Check if email was taken while pending
  const existingUser = await db.query.workspaceUsers.findFirst({
    where: eq(workspaceUsers.email, request.email),
    columns: { id: true },
  });
  if (existingUser) {
    return { success: false, error: "An account with this email already exists." };
  }

  const policy = await getPasswordPolicy();

  // Create the user account in a transaction
  const userId = createId();
  const now = new Date();

  await db.transaction(async (tx) => {
    // Create workspace user
    await tx.insert(workspaceUsers).values({
      id: userId,
      name: request.name,
      email: request.email,
      phone: request.phone,
      role: "engineer",
      title: "Engineer",
      passwordHash: request.passwordHash,
      passwordChangedAt: now,
      mustChangePassword: false,
      failedLoginAttempts: 0,
      passwordHistory: initialPasswordHistory(request.passwordHash, policy.passwordHistoryLimit),
      accountTier: "free",
      monthlyRunLimit: FREE_TIER_MONTHLY_RUN_LIMIT,
      signupCountry: request.country,
      company: request.company,
      regulatoryFocus: request.regulatoryFocus,
    });

    // Update signup request
    await tx
      .update(signupRequests)
      .set({
        status: "verified",
        verifiedAt: now,
        resultingUserId: userId,
      })
      .where(eq(signupRequests.id, request.id));

    // Link consents to user ID
    await tx
      .update(userConsents)
      .set({ userId })
      .where(eq(userConsents.email, request.email));
  });

  return { success: true, userId, email: request.email };
}
