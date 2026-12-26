/**
 * Free-tier signup module.
 *
 * Exports signup configuration, services, and quota enforcement.
 */

export {
  isFreeTierSignupEnabled,
  FREE_TIER_MONTHLY_RUN_LIMIT,
  TERMS_OF_SERVICE_URL,
  PRIVACY_POLICY_URL,
  CONSENT_VERSIONS,
  SIGNUP_CONSENT_TYPES,
} from "./config";
export {
  signupConsentsSchema,
  signupBodySchema,
  type SignupConsents,
  type SignupBody,
} from "./schema";
export {
  validateWorkEmail,
  emailValidationErrorMessage,
} from "./email-validation";
export {
  validatePhone,
  phoneValidationErrorMessage,
} from "./phone-validation";
export {
  FreeTierQuotaExceededError,
  isFreeTierQuotaExceededError,
  assertFreeTierQuotaAvailable,
  recordAiRun,
  getMonthlyAiRunCount,
  getUserQuotaInfo,
} from "./quota-enforcement";
export { freeTierQuotaExceededResponse } from "./quota-response";
