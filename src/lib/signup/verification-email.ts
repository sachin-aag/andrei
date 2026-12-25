/**
 * Email verification for free-tier signup.
 */

import {
  resolveResendApiKey,
  sendResendEmail,
} from "@/lib/auth/resend-email";
import { isTestLoginEnabled } from "@/lib/test/ai-bypass";

function getBaseUrl(): string {
  // Use NEXT_PUBLIC_APP_URL or AUTH_URL for the base URL
  const url =
    process.env.NEXT_PUBLIC_APP_URL ||
    process.env.AUTH_URL ||
    process.env.VERCEL_URL;
  if (url) {
    // Ensure it starts with https:// (or http:// for localhost)
    if (url.startsWith("http://") || url.startsWith("https://")) {
      return url;
    }
    return `https://${url}`;
  }
  return "http://localhost:3000";
}

function buildVerificationUrl(token: string): string {
  const base = getBaseUrl();
  return `${base}/signup/verify?token=${encodeURIComponent(token)}`;
}

function buildVerificationEmailHtml(name: string, verificationUrl: string): string {
  return `
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Verify your Andrei Health account</title>
</head>
<body style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; line-height: 1.6; color: #333; max-width: 600px; margin: 0 auto; padding: 20px;">
  <div style="text-align: center; margin-bottom: 30px;">
    <h1 style="color: #001838; margin: 0;">Andrei Health</h1>
  </div>
  
  <div style="background: #f9fafb; border-radius: 8px; padding: 24px; margin-bottom: 24px;">
    <h2 style="margin-top: 0; color: #001838;">Verify your email address</h2>
    <p>Hi ${escapeHtml(name)},</p>
    <p>Thank you for signing up for Andrei Health. Please click the button below to verify your email address and complete your account setup.</p>
    
    <div style="text-align: center; margin: 30px 0;">
      <a href="${escapeHtml(verificationUrl)}" 
         style="display: inline-block; background: #001838; color: white; text-decoration: none; padding: 12px 32px; border-radius: 6px; font-weight: 500;">
        Verify Email Address
      </a>
    </div>
    
    <p style="font-size: 14px; color: #666;">
      This link will expire in 24 hours. If you didn't create an account with Andrei Health, you can safely ignore this email.
    </p>
  </div>
  
  <div style="font-size: 12px; color: #666; text-align: center;">
    <p>
      If the button doesn't work, copy and paste this link into your browser:<br>
      <a href="${escapeHtml(verificationUrl)}" style="color: #001838; word-break: break-all;">
        ${escapeHtml(verificationUrl)}
      </a>
    </p>
    <p>&copy; ${new Date().getFullYear()} Andrei Health. All rights reserved.</p>
  </div>
</body>
</html>
  `.trim();
}

function buildVerificationEmailText(name: string, verificationUrl: string): string {
  return `
Verify your Andrei Health account

Hi ${name},

Thank you for signing up for Andrei Health. Please click the link below to verify your email address and complete your account setup.

${verificationUrl}

This link will expire in 24 hours. If you didn't create an account with Andrei Health, you can safely ignore this email.

© ${new Date().getFullYear()} Andrei Health. All rights reserved.
  `.trim();
}

function escapeHtml(str: string): string {
  return str
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

/**
 * Send a verification email to a new signup.
 * Skips sending when in test mode (ALLOW_TEST_LOGIN).
 */
export async function sendSignupVerificationEmail(
  email: string,
  name: string,
  token: string
): Promise<void> {
  // Skip in test mode
  if (isTestLoginEnabled()) {
    console.log(`[test] Would send verification email to ${email} with token ${token}`);
    return;
  }

  const apiKey = resolveResendApiKey();
  if (!apiKey) {
    console.error("Cannot send verification email: AUTH_RESEND_KEY not configured");
    throw new Error("Email service not configured");
  }

  const verificationUrl = buildVerificationUrl(token);

  await sendResendEmail({
    apiKey,
    to: email,
    subject: "Verify your Andrei Health account",
    html: buildVerificationEmailHtml(name, verificationUrl),
    text: buildVerificationEmailText(name, verificationUrl),
  });
}
