import { describe, expect, it } from "vitest";
import {
  categorizeCheckSpeed,
  partitionChecksBySpeed,
} from "./review-batch-types";

describe("categorizeCheckSpeed", () => {
  it("categorizes citations.resolves as fast", () => {
    expect(categorizeCheckSpeed("citations.resolves")).toBe("fast");
  });

  it("categorizes writing.cross_references as fast", () => {
    expect(categorizeCheckSpeed("writing.cross_references")).toBe("fast");
  });

  it("categorizes citations.external_refs as fast", () => {
    expect(categorizeCheckSpeed("citations.external_refs")).toBe("fast");
  });

  it("categorizes report.elr.* checks as fast (deterministic)", () => {
    expect(categorizeCheckSpeed("report.elr.date_validation")).toBe("fast");
    expect(categorizeCheckSpeed("report.elr.prose_check")).toBe("fast");
    expect(categorizeCheckSpeed("report.elr.any_check")).toBe("fast");
  });

  it("categorizes other report checks as slow", () => {
    expect(categorizeCheckSpeed("report.define")).toBe("slow");
    expect(categorizeCheckSpeed("report.measure")).toBe("slow");
  });

  it("categorizes fda checks as slow", () => {
    expect(categorizeCheckSpeed("fda.some_criterion")).toBe("slow");
  });

  it("categorizes other citations checks as slow", () => {
    expect(categorizeCheckSpeed("citations.support")).toBe("slow");
  });

  it("categorizes writing checks (except cross_references) as slow", () => {
    expect(categorizeCheckSpeed("writing.grammar")).toBe("slow");
  });

  it("categorizes unknown checks as slow by default", () => {
    expect(categorizeCheckSpeed("unknown.check")).toBe("slow");
  });
});

describe("partitionChecksBySpeed", () => {
  it("separates fast and slow checks", () => {
    const checkIds = [
      "citations.resolves",
      "report.define",
      "writing.cross_references",
      "fda.some_criterion",
      "citations.external_refs",
      "citations.support",
    ];

    const result = partitionChecksBySpeed(checkIds);

    expect(result.fast).toEqual([
      "citations.resolves",
      "writing.cross_references",
      "citations.external_refs",
    ]);
    expect(result.slow).toEqual([
      "report.define",
      "fda.some_criterion",
      "citations.support",
    ]);
  });

  it("handles empty input", () => {
    const result = partitionChecksBySpeed([]);
    expect(result.fast).toEqual([]);
    expect(result.slow).toEqual([]);
  });

  it("handles all fast checks", () => {
    const checkIds = ["citations.resolves", "writing.cross_references"];
    const result = partitionChecksBySpeed(checkIds);
    expect(result.fast).toEqual(checkIds);
    expect(result.slow).toEqual([]);
  });

  it("handles all slow checks", () => {
    const checkIds = ["report.define", "fda.criterion"];
    const result = partitionChecksBySpeed(checkIds);
    expect(result.fast).toEqual([]);
    expect(result.slow).toEqual(checkIds);
  });

  it("preserves order within each partition", () => {
    const checkIds = [
      "citations.resolves",
      "report.define",
      "writing.cross_references",
      "report.measure",
      "citations.external_refs",
      "fda.criterion",
    ];

    const result = partitionChecksBySpeed(checkIds);

    // Fast checks should maintain their relative order
    expect(result.fast).toEqual([
      "citations.resolves",
      "writing.cross_references",
      "citations.external_refs",
    ]);

    // Slow checks should maintain their relative order
    expect(result.slow).toEqual([
      "report.define",
      "report.measure",
      "fda.criterion",
    ]);
  });

  it("partitions ELR checks as fast", () => {
    const checkIds = [
      "report.elr.date_validation",
      "report.define",
      "report.elr.prose_check",
      "fda.criterion",
    ];

    const result = partitionChecksBySpeed(checkIds);

    expect(result.fast).toEqual([
      "report.elr.date_validation",
      "report.elr.prose_check",
    ]);
    expect(result.slow).toEqual([
      "report.define",
      "fda.criterion",
    ]);
  });
});
