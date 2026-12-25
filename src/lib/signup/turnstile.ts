/**
 * Cloudflare Turnstile verification for bot protection.
 * Bypassed in development when TURNSTILE_SECRET_KEY is not set.
 */

export interface TurnstileVerifyResult {
  success: boolean;
  error?: string;
}

const TURNSTILE_VERIFY_URL = "https://challenges.cloudflare.com/turnstile/v0/siteverify";

/**
 * Verifies a Turnstile token with Cloudflare.
 * Returns success: true if TURNSTILE_SECRET_KEY is not set (dev bypass).
 */
export async function verifyTurnstileToken(
  token: string | null | undefined,
  remoteIp?: string
): Promise<TurnstileVerifyResult> {
  const secretKey = process.env.TURNSTILE_SECRET_KEY;

  // Dev bypass: skip verification if secret key not configured
  if (!secretKey) {
    return { success: true };
  }

  if (!token) {
    return { success: false, error: "Missing Turnstile token" };
  }

  try {
    const formData = new URLSearchParams();
    formData.append("secret", secretKey);
    formData.append("response", token);
    if (remoteIp) {
      formData.append("remoteip", remoteIp);
    }

    const response = await fetch(TURNSTILE_VERIFY_URL, {
      method: "POST",
      body: formData,
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
      },
    });

    if (!response.ok) {
      return { success: false, error: "Turnstile verification service unavailable" };
    }

    const result = await response.json() as {
      success: boolean;
      "error-codes"?: string[];
    };

    if (result.success) {
      return { success: true };
    }

    const errorCodes = result["error-codes"] ?? [];
    return {
      success: false,
      error: `Turnstile verification failed: ${errorCodes.join(", ") || "unknown error"}`,
    };
  } catch (error) {
    console.error("Turnstile verification error:", error);
    return { success: false, error: "Turnstile verification failed" };
  }
}
