import { describe, expect, it } from "vitest";
import { activeFrameworks, activeMarkets } from "@/lib/dossier/frameworks";
import { EMPTY_DOSSIER_SCOPE, missingRequiredScopeFields, parseStoredScope, usScopeSchema } from "@/lib/dossier/scope";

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

  it("asks for EU fields only for the EU market, US fields only for the US market, and for a market", () => {
    const usOnly = { ...EMPTY_DOSSIER_SCOPE, manufacturerName: "M", tradeName: "T", marketsEu: false, marketsUs: true };
    expect(missingRequiredScopeFields(usOnly)).toEqual(["FDA class", "FDA pathway", "Product code", "Regulation number"]);
    const filled = { ...usOnly, us: { ...usOnly.us, deviceClass: "II" as const, pathway: "510k" as const, productCode: "MKZ", regulationNumber: "866.3390" } };
    expect(missingRequiredScopeFields(filled)).toEqual(["Predicate device"]);
    expect(missingRequiredScopeFields({ ...filled, us: { ...filled.us, predicates: [{ submissionNumber: "K123456", name: "", manufacturer: "" }] } })).toEqual([]);
    expect(missingRequiredScopeFields({ ...usOnly, marketsUs: false })).toEqual(["Market"]);
  });

  it("validates US identifiers and normalises their case", () => {
    const ok = usScopeSchema.parse({ productCode: "mkz", regulationNumber: "21 CFR 866.3390", predicates: [{ submissionNumber: "k123456" }] });
    expect(ok).toMatchObject({ productCode: "MKZ", regulationNumber: "866.3390", predicates: [{ submissionNumber: "K123456" }] });
    expect(usScopeSchema.safeParse({ productCode: "MK" }).success).toBe(false);
    expect(usScopeSchema.safeParse({ predicates: [{ submissionNumber: "K12345" }] }).success).toBe(false);
    expect(usScopeSchema.safeParse({ submissionNumber: "DEN200001" }).success).toBe(true);
  });
});
