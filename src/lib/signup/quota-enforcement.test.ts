import { vi, describe, it, expect } from "vitest";
import { FREE_TIER_MONTHLY_RUN_LIMIT } from "./config";

// Mock db before importing quota-enforcement to prevent DATABASE_URL error
vi.mock("@/db", () => ({
  db: {
    query: {
      workspaceUsers: { findFirst: vi.fn() },
      monthlyAiRuns: { findFirst: vi.fn() },
    },
    select: vi.fn(),
    insert: vi.fn(),
  },
}));

import {
  FreeTierQuotaExceededError,
  isFreeTierQuotaExceededError,
} from "./quota-enforcement";

describe("FREE_TIER_MONTHLY_RUN_LIMIT", () => {
  it("is set to 5 runs per month", () => {
    expect(FREE_TIER_MONTHLY_RUN_LIMIT).toBe(5);
  });
});

describe("FreeTierQuotaExceededError", () => {
  it("contains the limit and count information", () => {
    const error = new FreeTierQuotaExceededError(5, 5);
    
    expect(error.monthlyLimit).toBe(5);
    expect(error.currentCount).toBe(5);
    expect(error.message).toContain("5/5");
    expect(error.message).toContain("Monthly AI run limit reached");
    expect(error.message).toContain("resets at the start of each month");
  });

  it("is a proper Error subclass", () => {
    const error = new FreeTierQuotaExceededError(5, 5);
    expect(error).toBeInstanceOf(Error);
    expect(error.name).toBe("FreeTierQuotaExceededError");
  });
});

describe("isFreeTierQuotaExceededError", () => {
  it("returns true for FreeTierQuotaExceededError instances", () => {
    const error = new FreeTierQuotaExceededError(5, 5);
    expect(isFreeTierQuotaExceededError(error)).toBe(true);
  });

  it("returns false for other errors", () => {
    expect(isFreeTierQuotaExceededError(new Error("test"))).toBe(false);
    expect(isFreeTierQuotaExceededError(null)).toBe(false);
    expect(isFreeTierQuotaExceededError(undefined)).toBe(false);
    expect(isFreeTierQuotaExceededError("error")).toBe(false);
  });
});
