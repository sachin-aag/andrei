import { describe, expect, it } from "vitest";
import { activeFrameworks, activeMarkets } from "@/lib/dossier/frameworks";
import { EMPTY_DOSSIER_SCOPE, missingRequiredScopeFields, parseStoredScope } from "@/lib/dossier/scope";

describe("frameworks", () => {
  it("derives the frameworks from device type and markets", () => {
    expect(activeFrameworks({ product: "ivd", marketsEu: true, marketsUs: false })).toEqual(["ivdr"]);
    expect(activeFrameworks({ product: "ivd", marketsEu: true, marketsUs: true })).toEqual(["ivdr", "us"]);
    expect(activeFrameworks({ product: "ivd", marketsEu: false, marketsUs: true })).toEqual(["us"]);
    expect(activeMarkets({ marketsEu: false, marketsUs: false })).toEqual([]);
  });

  it("reads scopes stored before device types as IVDs on the EU market", () => {
    const old = parseStoredScope({ deviceClass: "C", marketsEu: true });
    expect(old.product).toBe("ivd");
    expect(activeFrameworks(old)).toEqual(["ivdr"]);
  });

  it("asks for EU fields only when the EU market is chosen, and for at least one market", () => {
    const usOnly = { ...EMPTY_DOSSIER_SCOPE, manufacturerName: "M", marketsEu: false, marketsUs: true };
    expect(missingRequiredScopeFields(usOnly)).toEqual([]);
    expect(missingRequiredScopeFields({ ...usOnly, marketsUs: false })).toEqual(["Market"]);
  });
});
