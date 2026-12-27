import { describe, expect, it } from "vitest";
import {
  ELR_DATE_SELECTION_DATASET,
  ELR_GOLD_TENANT,
  ELR_PROSE_CLAIMS_DATASET,
  elrDatasetNameForTenant,
  elrGoldDatasetName,
  elrSliceDatasetNamesForTenant,
  elrTenantSlug,
} from "./types";

describe("ELR tenant dataset names", () => {
  it("scopes each slice to a known pack and isolates tenants", () => {
    expect(elrDatasetNameForTenant(ELR_DATE_SELECTION_DATASET, "mj")).toBe(
      "elr-date-selection-mj"
    );
    expect(elrDatasetNameForTenant(ELR_PROSE_CLAIMS_DATASET, "demo")).toBe(
      "elr-prose-claims-demo"
    );
    expect(elrDatasetNameForTenant(ELR_DATE_SELECTION_DATASET, "mj")).not.toBe(
      elrDatasetNameForTenant(ELR_DATE_SELECTION_DATASET, "demo")
    );
  });

  it("maps unknown packs to unknown instead of mixing into mj", () => {
    expect(elrTenantSlug("")).toBe("unknown");
    expect(elrTenantSlug("other")).toBe("unknown");
    expect(elrDatasetNameForTenant(ELR_DATE_SELECTION_DATASET, "other")).toBe(
      "elr-date-selection-unknown"
    );
  });

  it("pins public gold to the MJ datasets", () => {
    expect(ELR_GOLD_TENANT).toBe("mj");
    expect(elrGoldDatasetName(ELR_DATE_SELECTION_DATASET)).toBe(
      "elr-date-selection-mj"
    );
    expect(elrGoldDatasetName(ELR_PROSE_CLAIMS_DATASET)).toBe(
      "elr-prose-claims-mj"
    );
    expect(elrSliceDatasetNamesForTenant("mj")).toEqual([
      "elr-date-selection-mj",
      "elr-prose-claims-mj",
    ]);
  });
});
