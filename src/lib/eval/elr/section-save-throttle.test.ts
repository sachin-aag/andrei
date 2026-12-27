import { afterEach, describe, expect, it } from "vitest";
import {
  recordSectionSaveCapture,
  resetSectionSaveCaptureThrottleForTests,
  SECTION_SAVE_CAPTURE_COOLDOWN_MS,
  shouldSkipSectionSaveCapture,
} from "./section-save-throttle";

const key = {
  reportId: "report-1",
  section: "define",
};

describe("section-save capture throttle", () => {
  afterEach(() => {
    resetSectionSaveCaptureThrottleForTests();
  });

  it("does not skip the first write", () => {
    expect(
      shouldSkipSectionSaveCapture({
        ...key,
        fingerprint: "fp-a",
        flush: "coalesced",
        now: 0,
      })
    ).toBe(false);
  });

  it("skips an unchanged payload on PATCH and POST", () => {
    recordSectionSaveCapture({ ...key, fingerprint: "fp-a", now: 0 });
    expect(
      shouldSkipSectionSaveCapture({
        ...key,
        fingerprint: "fp-a",
        flush: "coalesced",
        now: 1_000,
      })
    ).toBe(true);
    expect(
      shouldSkipSectionSaveCapture({
        ...key,
        fingerprint: "fp-a",
        flush: "immediate",
        now: 1_000,
      })
    ).toBe(true);
  });

  it("coalesces PATCH edits inside the cooldown, then POST flushes the latest", () => {
    recordSectionSaveCapture({ ...key, fingerprint: "fp-a", now: 0 });
    expect(
      shouldSkipSectionSaveCapture({
        ...key,
        fingerprint: "fp-b",
        flush: "coalesced",
        now: 10_000,
      })
    ).toBe(true);
    expect(
      shouldSkipSectionSaveCapture({
        ...key,
        fingerprint: "fp-b",
        flush: "immediate",
        now: 10_000,
      })
    ).toBe(false);
  });

  it("allows a coalesced write after the cooldown so in-session typing is not lost forever", () => {
    recordSectionSaveCapture({ ...key, fingerprint: "fp-a", now: 0 });
    expect(
      shouldSkipSectionSaveCapture({
        ...key,
        fingerprint: "fp-b",
        flush: "coalesced",
        now: SECTION_SAVE_CAPTURE_COOLDOWN_MS - 1,
      })
    ).toBe(true);
    expect(
      shouldSkipSectionSaveCapture({
        ...key,
        fingerprint: "fp-b",
        flush: "coalesced",
        now: SECTION_SAVE_CAPTURE_COOLDOWN_MS,
      })
    ).toBe(false);
  });

  it("does not share cooldown across sections or reports", () => {
    recordSectionSaveCapture({ ...key, fingerprint: "fp-a", now: 0 });
    expect(
      shouldSkipSectionSaveCapture({
        reportId: "report-1",
        section: "measure",
        fingerprint: "fp-a",
        flush: "coalesced",
        now: 1,
      })
    ).toBe(false);
    expect(
      shouldSkipSectionSaveCapture({
        reportId: "report-2",
        section: "define",
        fingerprint: "fp-a",
        flush: "coalesced",
        now: 1,
      })
    ).toBe(false);
  });
});
