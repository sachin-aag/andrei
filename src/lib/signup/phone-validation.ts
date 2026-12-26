/**
 * Phone validation for free-tier signup.
 * Accepts international formats (India, US, UK, EU, etc.).
 */

const PHONE_PATTERN = /^\+?[\d\s()-]+$/;
const MIN_DIGITS = 7;
const MAX_DIGITS = 15;

export type PhoneValidationReason = "required" | "invalid";

export type PhoneValidationResult =
  | { valid: true; normalized: string }
  | { valid: false; reason: PhoneValidationReason };

/**
 * Validates a phone number: non-empty after trim, only `+` / digits / spaces /
 * hyphens / parentheses, and 7–15 digits in total.
 */
export function validatePhone(phone: string): PhoneValidationResult {
  const trimmed = phone.trim();
  if (!trimmed) {
    return { valid: false, reason: "required" };
  }
  if (!PHONE_PATTERN.test(trimmed)) {
    return { valid: false, reason: "invalid" };
  }
  const digits = trimmed.replace(/\D/g, "");
  if (digits.length < MIN_DIGITS || digits.length > MAX_DIGITS) {
    return { valid: false, reason: "invalid" };
  }
  return { valid: true, normalized: trimmed };
}

export function phoneValidationErrorMessage(
  reason: PhoneValidationReason
): string {
  switch (reason) {
    case "required":
      return "Please enter a phone number.";
    case "invalid":
      return "Please enter a valid phone number.";
    default: {
      const exhaustive: never = reason;
      return exhaustive;
    }
  }
}
