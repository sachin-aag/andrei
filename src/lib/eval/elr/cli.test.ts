import { describe, expect, it } from "vitest";
import {
  databaseHostFromUrl,
  looksLikeNeonHost,
  parseElrEvalArgs,
} from "./cli";

describe("parseElrEvalArgs", () => {
  it("defaults to dry-run", () => {
    expect(parseElrEvalArgs([])).toMatchObject({ dryRun: true, write: false });
  });

  it("keeps backfill dry unless --write", () => {
    expect(parseElrEvalArgs(["--backfill"])).toMatchObject({
      backfill: true,
      write: false,
      dryRun: false,
    });
  });

  it("rejects unknown flags", () => {
    expect(() => parseElrEvalArgs(["--live"])).toThrow(/Unknown flag/);
  });
});

describe("databaseHostFromUrl", () => {
  it("prints the host only", () => {
    expect(
      databaseHostFromUrl(
        "postgresql://andrei:secret@ep-foo.neon.tech/andrei?sslmode=require"
      )
    ).toBe("ep-foo.neon.tech");
    expect(looksLikeNeonHost("ep-foo.neon.tech")).toBe(true);
    expect(databaseHostFromUrl("postgresql://andrei:andrei@localhost:5432/andrei_dev")).toBe(
      "localhost"
    );
  });
});
