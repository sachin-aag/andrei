import { describe, expect, it } from "vitest";
import type { DeviceFlag } from "@/lib/dossier/catalogue/scope-flags";
import {
  CATALOGUE_VERSION,
  IVDR_CATALOGUE,
  catalogueRowsForSlot,
  catalogueWithApplicability,
  getCatalogueRow,
  resolveCatalogueRef,
} from "@/lib/dossier/catalogue";
import { MOCK_DOSSIER_ANSWER_KEY } from "@/lib/dossier/eval/mock-dossier";
import { slotsForCatalogueText } from "@/lib/dossier/catalogue/catalogue-slot-map";
import { DOSSIER_CHECKS, RELEASE_1_CHECK_IDS } from "@/lib/dossier/catalogue/checks";
import { isSlotKey } from "@/lib/dossier/catalogue/slots";

describe("IVDR Requirement Catalogue v1", () => {
  it("holds the 235 sheet rows plus the Module 2 LA- additions", () => {
    expect(CATALOGUE_VERSION).toBe("ivdr-v1-2026-11-16");
    expect(IVDR_CATALOGUE.filter((row) => !row.andreiAddition)).toHaveLength(235);
    expect(IVDR_CATALOGUE.filter((row) => row.andreiAddition).map((r) => r.id)).toEqual([
      "LA-NB-CERT",
      "LA-NB-FINDINGS",
      "LA-FDA-AI",
    ]);
  });

  it("maps every row to at least one known slot", () => {
    const unmapped = IVDR_CATALOGUE.filter((row) => row.slots.length === 0);
    expect(unmapped.map((row) => `${row.id}: ${row.expectedDocument}`)).toEqual([]);
    for (const row of IVDR_CATALOGUE) {
      for (const slot of row.slots) expect(isSlotKey(slot)).toBe(true);
    }
  });

  it.each([
    ["T-0", ["dossier_index"]],
    ["T-1.1(b)", ["udi_register"]],
    ["T-4(d)", ["gspr_checklist"]],
    ["G-20.4.1(w)", ["ifu"]],
    ["LA-DoC", ["eu_doc"]],
    ["LA-SSP", ["ssp"]],
    ["PM-2(b)", ["pms_report_psur"]],
    ["PE-B.5.2", ["pmpf"]],
    ["LA-NB-CERT", ["nb_certificate"]],
  ])("maps %s to %j", (id, slots) => {
    expect(getCatalogueRow(id)?.slots).toEqual(slots);
  });

  it("splits combined expected documents across slots", () => {
    expect(slotsForCatalogueText("PER (with SVR, APR, CPR)")).toEqual(
      expect.arrayContaining(["per", "scientific_validity", "analytical_performance", "clinical_performance"])
    );
  });

  it("resolves every answer-key catalogue reference, falling back to the parent row", () => {
    const refs = MOCK_DOSSIER_ANSWER_KEY.issues
      .flatMap((issue) => issue.catalogueRefs)
      .filter((ref) => /^(G|T|PE|PM|LA)-/.test(ref));
    const unresolved = refs.filter((ref) => !resolveCatalogueRef(ref));
    expect(unresolved).toEqual([]);
    expect(resolveCatalogueRef("G-20.4.1(c)(vii)")?.id).toBe("G-20.4.1(c)");
    expect(resolveCatalogueRef("PM-1(b)-x (Annex III 1(b))")?.id).toBe("PM-1(b)-x");
    expect(resolveCatalogueRef("T-1.1(c)(vii)")?.id).toBe("T-1.1(c)(vii)");
    expect(resolveCatalogueRef("X-99")).toBeUndefined();
  });

  it("hides PSUR rows for class B and self-test rows for professional devices", () => {
    const classB = catalogueWithApplicability({ deviceClass: "B", flags: [] });
    const psur = classB.find((row) => row.id === "PM-2(b)");
    expect(psur?.applicabilityResult.status).toBe("not_applicable");
    const selfTestRows = classB.filter((row) => row.applicability === "SELF-TEST");
    expect(selfTestRows.length).toBeGreaterThan(0);
    expect(selfTestRows.every((row) => row.applicabilityResult.status === "not_applicable")).toBe(true);
  });

  it("gives each core slot catalogue rows to report against", () => {
    for (const slot of ["ifu", "eu_doc", "gspr_checklist", "risk_management", "per"]) {
      expect(catalogueRowsForSlot(slot).length, slot).toBeGreaterThan(0);
    }
  });
});

describe("check registry", () => {
  it("lists the 11 Module 6 release-1 checks", () => {
    expect(RELEASE_1_CHECK_IDS).toEqual([
      "C-01", "C-02", "C-03", "C-04", "C-05", "C-06", "C-07", "C-11", "C-13", "C-14", "C-15",
    ]);
  });

  it("references only known slots", () => {
    for (const check of DOSSIER_CHECKS) {
      for (const slot of check.documentSlots) expect(isSlotKey(slot), `${check.id} ${slot}`).toBe(true);
    }
  });

  it("marks the needs-expert checks C-08 and C-09", () => {
    expect(DOSSIER_CHECKS.filter((c) => c.needsExpert).map((c) => c.id)).toEqual(["C-08", "C-09"]);
  });
});

describe("requirement refs across frameworks", () => {
  it("reads bare refs as IVDR and prefixed refs as their framework", async () => {
    const { parseCatalogueRef, formatCatalogueRef } = await import("@/lib/dossier/catalogue");
    expect(parseCatalogueRef("G-20.2(a)")).toEqual({ framework: "ivdr", id: "G-20.2(a)" });
    expect(parseCatalogueRef("us:809.10(b)(5)")).toEqual({ framework: "us", id: "809.10(b)(5)" });
    expect(parseCatalogueRef("xx:1")).toEqual({ framework: "ivdr", id: "xx:1" });
    expect(formatCatalogueRef("ivdr", "G-20.2(a)")).toBe("G-20.2(a)");
    expect(formatCatalogueRef("us", "809.10(b)")).toBe("us:809.10(b)");
  });

  it("formats an IVDR-only list as before and groups once several frameworks appear", async () => {
    const { formatRequirementRefs } = await import("@/lib/dossier/dto");
    expect(formatRequirementRefs([{ id: "T-1.1(a)", framework: "ivdr" }, { id: "G-20.2(a)", framework: "ivdr" }])).toBe("T-1.1(a), G-20.2(a)");
    expect(formatRequirementRefs([{ id: "T-1.1(a)", framework: "ivdr" }, { id: "809.10(b)", framework: "us" }])).toBe("IVDR: T-1.1(a) · FDA: 809.10(b)");
  });
});

describe("US catalogue v1 and the IVDR → US crosswalk", () => {
  it("gives every row a source, link, applicability and known slots, with unique ids", async () => {
    const { catalogueFor } = await import("@/lib/dossier/catalogue");
    const { isSlotKey } = await import("@/lib/dossier/catalogue/slots");
    const us = catalogueFor("us")!;
    expect(us.status).toContain("draft");
    expect(new Set(us.rows.map((r) => r.id)).size).toBe(us.rows.length);
    for (const row of us.rows) {
      expect(row.sourceRef, row.id).not.toBe("");
      expect(row.link, row.id).toMatch(/^https:\/\//);
      expect(row.applicability, row.id).not.toBe("");
      expect(row.slots.length, row.id).toBeGreaterThan(0);
      for (const slot of row.slots) expect(isSlotKey(slot), `${row.id} → ${slot}`).toBe(true);
    }
  });

  it("maps only onto rows that exist, from IVDR rows that exist", async () => {
    const { getCatalogueRow } = await import("@/lib/dossier/catalogue");
    const { CROSSWALK } = await import("@/lib/dossier/catalogue/crosswalk");
    for (const [ivdr, targets] of Object.entries(CROSSWALK.us!)) {
      expect(getCatalogueRow(ivdr), ivdr).toBeDefined();
      for (const target of targets) expect(getCatalogueRow(`us:${target}`), `${ivdr} → ${target}`).toBeDefined();
    }
  });

  it("covers every IVDR ref a shared check cites on the IVD mock", async () => {
    const { crosswalkCoverage } = await import("../../../../scripts/dossier/crosswalk-coverage");
    expect(crosswalkCoverage().us!.unmapped).toEqual([]);
    expect(crosswalkCoverage().mdr!.unmapped).toEqual([]);
    expect(crosswalkCoverage().mdr!.used.length).toBeGreaterThan(0);
  });

  it("applies 510(k) rows by pathway and Rx / OTC rows by use", async () => {
    const { evaluateRowApplicability } = await import("@/lib/dossier/catalogue/applicability");
    const base = { deviceClass: null, flags: [], markets: ["us" as const] };
    expect(evaluateRowApplicability("510(K)", { ...base, usPathway: "510k" }).status).toBe("applies");
    expect(evaluateRowApplicability("510(K)", { ...base, usPathway: "de_novo" }).status).toBe("not_applicable");
    expect(evaluateRowApplicability("RX", { ...base, usUseType: "otc" }).status).toBe("not_applicable");
    expect(evaluateRowApplicability("RX", { ...base, usUseType: "both" }).status).toBe("applies");
    expect(evaluateRowApplicability("OTC", base).status).toBe("conditional");
  });
});

describe("MDR catalogue v1 and the IVDR → MDR crosswalk (plan 2, P15)", () => {
  it("gives every row a source, EUR-Lex link, applicability and known slots, with unique ids", async () => {
    const { catalogueFor } = await import("@/lib/dossier/catalogue");
    const { isSlotKey } = await import("@/lib/dossier/catalogue/slots");
    const mdr = catalogueFor("mdr")!;
    expect(mdr.status).toContain("draft");
    expect(new Set(mdr.rows.map((r) => r.id)).size).toBe(mdr.rows.length);
    for (const row of mdr.rows) {
      expect(row.sourceRef, row.id).not.toBe("");
      expect(row.link, row.id).toMatch(/^https:\/\/eur-lex\.europa\.eu/);
      expect(row.requirement.length, row.id).toBeGreaterThan(20);
      expect(row.slots.length, row.id).toBeGreaterThan(0);
      for (const slot of row.slots) expect(isSlotKey(slot), `${row.id} → ${slot}`).toBe(true);
    }
  });

  it("maps every reviewed IVDR ref the US crosswalk has onto MDR rows that exist", async () => {
    const { getCatalogueRow } = await import("@/lib/dossier/catalogue");
    const { CROSSWALK } = await import("@/lib/dossier/catalogue/crosswalk");
    expect(Object.keys(CROSSWALK.mdr!).sort()).toEqual(Object.keys(CROSSWALK.us!).sort());
    for (const [ivdr, targets] of Object.entries(CROSSWALK.mdr!)) {
      expect(getCatalogueRow(ivdr), ivdr).toBeDefined();
      for (const target of targets) expect(getCatalogueRow(`mdr:${target}`), `${ivdr} → ${target}`).toBeDefined();
    }
  });

  it("applies MDR rows by class and flag", async () => {
    const { catalogueWithApplicability } = await import("@/lib/dossier/catalogue");
    const status = (deviceClass: "I" | "IIa" | "IIb" | "III", flags: DeviceFlag[], id: string) =>
      catalogueWithApplicability({ product: "md", deviceClass, flags }, ["mdr"]).find((r) => r.id === id)!.applicabilityResult.status;
    expect(status("IIb", ["implantable"], "Art.32(2)")).toBe("applies");
    expect(status("IIb", [], "Art.32(2)")).toBe("not_applicable");
    expect(status("III", [], "Art.32(2)")).toBe("applies");
    expect(status("I", [], "Art.86")).toBe("not_applicable");
    expect(status("IIa", [], "Art.86")).toBe("applies");
    expect(status("I", [], "Art.56")).toBe("not_applicable");
    expect(status("IIa", ["sterile"], "II-6.2(e)")).toBe("applies");
  });
});
