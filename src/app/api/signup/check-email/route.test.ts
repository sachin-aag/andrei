import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/db", () => ({
  db: {
    query: {
      workspaceUsers: { findFirst: vi.fn() },
      signupRequests: { findFirst: vi.fn() },
      freeTierWaitlist: { findFirst: vi.fn() },
    },
  },
}));

vi.mock("next/headers", () => ({
  headers: vi.fn(async () => ({
    get: (name: string) => (name === "x-forwarded-for" ? "203.0.113.50" : null),
  })),
}));

import { db } from "@/db";
import {
  resetIpRateLimitForTests,
  SIGNUP_CHECK_EMAIL_RATE_LIMIT,
} from "@/lib/signup/ip-rate-limit";
import { POST } from "./route";

function jsonRequest(body: unknown) {
  return new Request("http://localhost/api/signup/check-email", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

describe("POST /api/signup/check-email", () => {
  const previousFlag = process.env.ENABLE_FREE_SIGNUP;

  beforeEach(() => {
    vi.clearAllMocks();
    resetIpRateLimitForTests();
    process.env.ENABLE_FREE_SIGNUP = "true";
    vi.mocked(db.query.workspaceUsers.findFirst).mockResolvedValue(undefined);
    vi.mocked(db.query.signupRequests.findFirst).mockResolvedValue(undefined);
    vi.mocked(db.query.freeTierWaitlist.findFirst).mockResolvedValue(undefined);
  });

  afterEach(() => {
    resetIpRateLimitForTests();
    if (previousFlag === undefined) {
      delete process.env.ENABLE_FREE_SIGNUP;
    } else {
      process.env.ENABLE_FREE_SIGNUP = previousFlag;
    }
  });

  it("returns 404 when free signup is disabled", async () => {
    process.env.ENABLE_FREE_SIGNUP = "false";
    const response = await POST(jsonRequest({ email: "jane@acmepharma.com" }));
    expect(response.status).toBe(404);
    expect(db.query.workspaceUsers.findFirst).not.toHaveBeenCalled();
  });

  it("flags personal and disposable email providers without hitting the user table", async () => {
    const personal = await POST(jsonRequest({ email: "jane@gmail.com" }));
    expect(personal.status).toBe(200);
    await expect(personal.json()).resolves.toMatchObject({
      available: false,
      reason: "consumer_domain",
      error:
        "Please use a work email address (personal email providers are not accepted).",
    });

    const disposable = await POST(jsonRequest({ email: "temp@mailinator.com" }));
    expect(disposable.status).toBe(200);
    await expect(disposable.json()).resolves.toMatchObject({
      available: false,
      reason: "disposable_domain",
    });
    expect(db.query.workspaceUsers.findFirst).not.toHaveBeenCalled();
  });

  it("returns available for an unregistered work email", async () => {
    const response = await POST(jsonRequest({ email: "jane@acmepharma.com" }));
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ available: true });
  });

  it("returns registered when the email already has a workspace user", async () => {
    vi.mocked(db.query.workspaceUsers.findFirst).mockResolvedValue({
      id: "user-1",
    } as never);
    const response = await POST(jsonRequest({ email: "Jane@AcmePharma.com" }));
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({
      available: false,
      reason: "registered",
      error: "This email is already registered. Sign in instead.",
    });
  });

  it("returns pending_verification for a live unverified signup", async () => {
    vi.mocked(db.query.signupRequests.findFirst).mockResolvedValue({
      id: "req-1",
      verificationTokenExpiresAt: new Date(Date.now() + 60_000),
    } as never);
    const response = await POST(jsonRequest({ email: "jane@acmepharma.com" }));
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({
      available: false,
      reason: "pending_verification",
    });
  });

  it("rate-limits repeated checks from the same IP", async () => {
    for (let i = 0; i < SIGNUP_CHECK_EMAIL_RATE_LIMIT; i += 1) {
      const response = await POST(
        jsonRequest({ email: `user${i}@acmepharma.com` })
      );
      expect(response.status).toBe(200);
    }
    const blocked = await POST(jsonRequest({ email: "last@acmepharma.com" }));
    expect(blocked.status).toBe(429);
    expect(blocked.headers.get("Retry-After")).toBeTruthy();
    await expect(blocked.json()).resolves.toMatchObject({
      error: expect.stringContaining("Too many requests"),
    });
  });
});
