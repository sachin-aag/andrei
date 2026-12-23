/**
 * HTTP response utilities for free-tier quota enforcement.
 */

import { NextResponse } from "next/server";
import { FreeTierQuotaExceededError } from "./quota-enforcement";

/**
 * Returns a JSON response for a quota exceeded error.
 */
export function freeTierQuotaExceededResponse(
  err: FreeTierQuotaExceededError
): Response {
  return NextResponse.json(
    {
      error: "quota_exceeded",
      message: err.message,
      details: {
        monthlyLimit: err.monthlyLimit,
        currentCount: err.currentCount,
      },
    },
    { status: 429 }
  );
}
