/**
 * HTTP response utilities for free-tier quota enforcement.
 */

import { NextResponse } from "next/server";
import { FreeTierQuotaExceededError } from "./quota-enforcement";

/** Contact email for quota increase requests. */
export const QUOTA_CONTACT_EMAIL = "sachin@andreihealth.com";

/** Calendly link for booking a call to discuss quota increase. */
export const QUOTA_CALL_LINK = "https://calendly.com/andrei-health/demo";

/**
 * Returns a JSON response for a quota exceeded error.
 * Includes a CTA to book a call to discuss increasing quota.
 */
export function freeTierQuotaExceededResponse(
  err: FreeTierQuotaExceededError
): Response {
  return NextResponse.json(
    {
      error: "quota_exceeded",
      message: `${err.message} Want more AI runs? Book a call with our team to discuss your needs.`,
      details: {
        monthlyLimit: err.monthlyLimit,
        currentCount: err.currentCount,
      },
      cta: {
        label: "Book a call",
        url: QUOTA_CALL_LINK,
        email: QUOTA_CONTACT_EMAIL,
      },
    },
    { status: 429 }
  );
}
