import { describe, expect, it } from "vitest";
import { elrYmdKey, stripInlineCitationMarkers } from "./elr-dates";

describe("stripInlineCitationMarkers", () => {
  it("strips a single citation marker from end of string", () => {
    expect(stripInlineCitationMarkers("23/07/2026 [1]")).toBe("23/07/2026");
  });

  it("strips multiple citation markers", () => {
    expect(stripInlineCitationMarkers("23/07/2026 [1] [2]")).toBe("23/07/2026");
  });

  it("strips comma-separated citation markers", () => {
    expect(stripInlineCitationMarkers("23/07/2026 [1,2]")).toBe("23/07/2026");
    expect(stripInlineCitationMarkers("23/07/2026 [1, 2, 3]")).toBe("23/07/2026");
  });

  it("preserves string without citation markers", () => {
    expect(stripInlineCitationMarkers("23/07/2026")).toBe("23/07/2026");
    expect(stripInlineCitationMarkers("29-Jun-2026")).toBe("29-Jun-2026");
  });

  it("handles empty and whitespace strings", () => {
    expect(stripInlineCitationMarkers("")).toBe("");
    expect(stripInlineCitationMarkers("  ")).toBe("");
  });

  it("strips markers with extra whitespace", () => {
    expect(stripInlineCitationMarkers("23/07/2026  [ 1 ]")).toBe("23/07/2026");
  });
});

describe("elrYmdKey", () => {
  it("parses date with trailing citation marker", () => {
    expect(elrYmdKey("23/07/2026 [1]")).toBe("2026-07-23");
  });

  it("parses date with multiple citation markers", () => {
    expect(elrYmdKey("23/07/2026 [1] [2]")).toBe("2026-07-23");
    expect(elrYmdKey("23/07/2026 [1,2,3]")).toBe("2026-07-23");
  });

  it("parses various date formats without citation markers", () => {
    expect(elrYmdKey("23/07/2026")).toBe("2026-07-23");
    expect(elrYmdKey("29-Jun-2026")).toBe("2026-06-29");
    expect(elrYmdKey("2026-06-29")).toBe("2026-06-29");
  });

  it("returns null for null/undefined input", () => {
    expect(elrYmdKey(null)).toBeNull();
    expect(elrYmdKey(undefined)).toBeNull();
  });

  it("returns null for unparseable input", () => {
    expect(elrYmdKey("not a date")).toBeNull();
    expect(elrYmdKey("")).toBeNull();
  });
});
