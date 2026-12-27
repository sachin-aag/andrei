import { describe, expect, it } from "vitest";
import { elrDatasetSampleRate, isElrJudgeUploadEnabled } from "./env";

describe("ELR eval env flags", () => {
  it("defaults sample rate to 0.1 and clamps", () => {
    expect(elrDatasetSampleRate({})).toBe(0.1);
    expect(elrDatasetSampleRate({ ELR_DATASET_SAMPLE_RATE: "0.25" })).toBe(
      0.25
    );
    expect(elrDatasetSampleRate({ ELR_DATASET_SAMPLE_RATE: "2" })).toBe(1);
    expect(elrDatasetSampleRate({ ELR_DATASET_SAMPLE_RATE: "-1" })).toBe(0);
  });

  it("keeps judge upload off by default", () => {
    expect(isElrJudgeUploadEnabled({})).toBe(false);
    expect(isElrJudgeUploadEnabled({ ELR_JUDGE_UPLOAD: "yes" })).toBe(true);
  });
});
