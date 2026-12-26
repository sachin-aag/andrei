import { afterEach, describe, expect, it } from "vitest";
import { consumeIpRateLimit, resetIpRateLimitForTests } from "./ip-rate-limit";

describe("consumeIpRateLimit", () => {
  afterEach(() => {
    resetIpRateLimitForTests();
  });

  it("allows requests under the limit and blocks the rest", () => {
    const key = "signup-check-email:1.1.1.1";
    const now = 1_000_000;
    expect(
      consumeIpRateLimit({ key, limit: 2, windowMs: 60_000, now })
    ).toEqual({ allowed: true });
    expect(
      consumeIpRateLimit({ key, limit: 2, windowMs: 60_000, now: now + 10 })
    ).toEqual({ allowed: true });
    expect(
      consumeIpRateLimit({ key, limit: 2, windowMs: 60_000, now: now + 20 })
    ).toEqual({ allowed: false, retryAfterSeconds: 60 });
  });

  it("isolates keys so one IP does not starve another", () => {
    const now = 2_000_000;
    consumeIpRateLimit({
      key: "a",
      limit: 1,
      windowMs: 60_000,
      now,
    });
    expect(
      consumeIpRateLimit({
        key: "b",
        limit: 1,
        windowMs: 60_000,
        now,
      })
    ).toEqual({ allowed: true });
  });
});
