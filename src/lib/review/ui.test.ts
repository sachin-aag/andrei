import { describe, expect, it } from "vitest";
import type { ReviewCategory } from "./ui";
import { reviewRunWaves } from "./ui";

function check(id: string, category: ReviewCategory, kind: "run" | "live" = "run") {
  return { id, category, kind };
}

describe("reviewRunWaves", () => {
  it("splits Run all into one wave per category", () => {
    const checks = [
      check("report.criteria.define", "report"),
      check("citations.resolves", "citations"),
      check("writing.grammar", "writing"),
    ];
    const waves = reviewRunWaves(checks);
    expect(waves).toEqual([
      { category: "report" },
      { category: "citations" },
      { category: "writing" },
    ]);
  });

  it("omits categories with no run-kind checks", () => {
    const checks = [
      check("report.criteria.define", "report", "live"),
      check("citations.resolves", "citations"),
    ];
    const waves = reviewRunWaves(checks);
    expect(waves).toEqual([{ category: "citations" }]);
  });

  it("batches explicit checkIds into waves of MAX_CHECKS_PER_WAVE", () => {
    const checkIds = Array.from({ length: 20 }, (_, i) => `check-${i}`);
    const waves = reviewRunWaves([], { checkIds });
    expect(waves.length).toBe(3);
    expect(waves[0]?.checkIds?.length).toBe(8);
    expect(waves[1]?.checkIds?.length).toBe(8);
    expect(waves[2]?.checkIds?.length).toBe(4);
    expect(waves.flatMap((w) => w.checkIds ?? [])).toEqual(checkIds);
  });

  it("batches a large category into multiple checkIds waves", () => {
    const checks = Array.from({ length: 15 }, (_, i) =>
      check(`report.criteria.section_${i}`, "report")
    );
    const waves = reviewRunWaves(checks);
    expect(waves.length).toBe(2);
    expect(waves[0]?.checkIds?.length).toBe(8);
    expect(waves[1]?.checkIds?.length).toBe(7);
    expect(waves.every((w) => w.category === undefined)).toBe(true);
  });

  it("batches when requesting a specific large category", () => {
    const checks = Array.from({ length: 12 }, (_, i) =>
      check(`report.criteria.section_${i}`, "report")
    );
    const waves = reviewRunWaves(checks, { category: "report" });
    expect(waves.length).toBe(2);
    expect(waves[0]?.checkIds?.length).toBe(8);
    expect(waves[1]?.checkIds?.length).toBe(4);
  });

  it("returns single category wave when category has <= 8 checks", () => {
    const checks = Array.from({ length: 5 }, (_, i) =>
      check(`report.criteria.section_${i}`, "report")
    );
    const waves = reviewRunWaves(checks, { category: "report" });
    expect(waves).toEqual([{ category: "report" }]);
  });

  it("returns single checkIds wave when <= 8 checkIds requested", () => {
    const checkIds = ["check-1", "check-2", "check-3"];
    const waves = reviewRunWaves([], { checkIds });
    expect(waves).toEqual([{ checkIds }]);
  });

  it("handles multiple categories with varying sizes", () => {
    const checks = [
      ...Array.from({ length: 12 }, (_, i) =>
        check(`report.criteria.section_${i}`, "report")
      ),
      ...Array.from({ length: 3 }, (_, i) =>
        check(`fda.criterion_${i}`, "fda")
      ),
      ...Array.from({ length: 10 }, (_, i) =>
        check(`citations.check_${i}`, "citations")
      ),
    ];
    const waves = reviewRunWaves(checks);
    const reportWaves = waves.filter(
      (w) =>
        w.category === "report" ||
        w.checkIds?.some((id) => id.startsWith("report."))
    );
    const fdaWaves = waves.filter(
      (w) =>
        w.category === "fda" || w.checkIds?.some((id) => id.startsWith("fda."))
    );
    const citationWaves = waves.filter(
      (w) =>
        w.category === "citations" ||
        w.checkIds?.some((id) => id.startsWith("citations."))
    );
    expect(reportWaves.length).toBe(2);
    expect(fdaWaves).toEqual([{ category: "fda" }]);
    expect(citationWaves.length).toBe(2);
  });
});
