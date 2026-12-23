/**
 * Signup service for free-tier account creation.
 * Handles signup request creation, waitlist entries, consent logging, and verification emails.
 */

import { createHash, randomBytes } from "crypto";
import { createId } from "@paralleldrive/cuid2";
import { eq } from "drizzle-orm";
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
  VERIFICATION_TOKEN_EXPIRY_HOURS,
  isEuEeaCountry,
} from "./config";
import { sendSignupVerificationEmail } from "./verification-email";
import { initialPasswordHistory } from "@/lib/auth/password-history";
import { getPasswordPolicy } from "@/lib/auth/password-policy";

export interface SignupRequest {
  email: string;
  name: string;
  password: string;
  country: string;
  company?: string;
  regulatoryFocus?: string;
  ipAddress?: string;
  userAgent?: string;
}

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
 * Check if an email is already registered or has a pending signup.
 */
async function isEmailTaken(email: string): Promise<boolean> {
  const lowerEmail = email.toLowerCase();

  // Check workspace_users
  const existingUser = await db.query.workspaceUsers.findFirst({
    where: eq(workspaceUsers.email, lowerEmail),
    columns: { id: true },
  });
  if (existingUser) return true;

  // Check pending signup requests (non-expired)
  const pendingRequest = await db.query.signupRequests.findFirst({
    where: eq(signupRequests.email, lowerEmail),
    columns: { id: true, status: true, verificationTokenExpiresAt: true },
  });
  if (
    pendingRequest &&
    pendingRequest.status === "pending_verification" &&
    pendingRequest.verificationTokenExpiresAt > new Date()
  ) {
    return true;
  }

  // Check waitlist
  const waitlistEntry = await db.query.freeTierWaitlist.findFirst({
    where: eq(freeTierWaitlist.email, lowerEmail),
    columns: { id: true, processedAt: true },
  });
  if (waitlistEntry && !waitlistEntry.processedAt) {
    return true;
  }

  return false;
}

/**
 * Record consent entries for a signup.
 */
async function recordConsents(
  email: string,
  ipHash: string | null,
  userAgent: string | undefined,
  consentedAt: Date
): Promise<void> {
  const consentEntries: typeof userConsents.$inferInsert[] = [
    {
      id: createId(),
      email,
      consentType: "tos",
      consentVersion: CONSENT_VERSIONS.tos,
      granted: true,
      ipHash,
      userAgent,
      source: "signup",
      createdAt: consentedAt,
    },
    {
      id: createId(),
      email,
      consentType: "privacy",
      consentVersion: CONSENT_VERSIONS.privacy,
      granted: true,
      ipHash,
      userAgent,
      source: "signup",
      createdAt: consentedAt,
    },
    {
      id: createId(),
      email,
      consentType: "age_attestation",
      consentVersion: CONSENT_VERSIONS.age_attestation,
      granted: true,
      ipHash,
      userAgent,
      source: "signup",
      createdAt: consentedAt,
    },
    {
      id: createId(),
      email,
      consentType: "ai_training",
      consentVersion: CONSENT_VERSIONS.ai_training,
      granted: true,
      ipHash,
      userAgent,
      source: "signup",
      createdAt: consentedAt,
    },
    {
      id: createId(),
      email,
      consentType: "retention_notice",
      consentVersion: CONSENT_VERSIONS.retention_notice,
      granted: true,
      ipHash,
      userAgent,
      source: "signup",
      createdAt: consentedAt,
    },
  ];

  await db.insert(userConsents).values(consentEntries);
}

/**
 * Process a signup request.
 * Routes to waitlist (EU/EEA) or creates verification-pending signup (non-EU/EEA).
 */
export async function processSignup(request: SignupRequest): Promise<SignupResult> {
  const email = request.email.toLowerCase().trim();
  const name = request.name.trim();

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

  // Record consents
  await recordConsents(email, ipHash, request.userAgent, consentedAt);

  if (isEuEeaCountry(countryCode)) {
    // EU/EEA: Add to waitlist for manual onboarding
    await db.insert(freeTierWaitlist).values({
      id: createId(),
      email,
      name,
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
