import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { docxVersionText } from "@/lib/dossier/docx-text";
import {
  dossierScopeSchema,
  EMPTY_DOSSIER_SCOPE,
  missingRequiredScopeFields,
  parseStoredScope,
} from "@/lib/dossier/scope";
import { extractScopeCandidates, mergeScopeCandidates } from "@/lib/dossier/scope-extract";
import { activeFrameworks } from "@/lib/dossier/frameworks";

const DIR = "src/lib/dossier/__fixtures__/mock-dossier";

async function candidatesFor(file: string) {
  const text = await docxVersionText(fs.readFileSync(path.join(DIR, file)));
  return { versionId: file, filename: path.basename(file), candidates: extractScopeCandidates(text.body) };
}

describe("dossier scope schema", () => {
  it("fills defaults and survives older / partial stored shapes", () => {
    expect(parseStoredScope({})).toEqual(EMPTY_DOSSIER_SCOPE);
    expect(parseStoredScope({ deviceClass: "C", unknown: 1 }).deviceClass).toBe("C");
    expect(parseStoredScope({ deviceClass: "Z" })).toEqual(EMPTY_DOSSIER_SCOPE);
  });

  it("validates NB numbers and dates", () => {
    expect(dossierScopeSchema.safeParse({ nbNumber: "99" }).success).toBe(false);
    expect(dossierScopeSchema.safeParse({ nbNumber: "9999" }).success).toBe(true);
    expect(dossierScopeSchema.safeParse({ certificateExpiry: "31.12.2027" }).success).toBe(false);
  });

  it("requires identity fields before confirming, NB only above class A", () => {
    expect(missingRequiredScopeFields(EMPTY_DOSSIER_SCOPE)).toEqual([
      "Manufacturer",
      "Basic UDI-DI",
      "Class",
      "Classification rule",
    ]);
    const classC = {
      ...EMPTY_DOSSIER_SCOPE,
      manufacturerName: "Neckar Diagnostics GmbH",
      basicUdiDis: ["TEST-BUDI-NDX-CTNG-01"],
      deviceClass: "C" as const,
      classificationRule: "Annex VIII, Rule 3(a)",
    };
    expect(missingRequiredScopeFields(classC)).toEqual(["Notified body number"]);
    expect(missingRequiredScopeFields({ ...classC, deviceClass: "A" })).toEqual([]);
  });
});

describe("scope pre-fill on the mock dossier", () => {
  it("reads the device description's administrative table", async () => {
    const { candidates } = await candidatesFor("v1/01_ND-TD-101_Device_description_and_specification.docx");
    expect(candidates.basicUdiDi?.value).toBe("TEST-BUDI-NDX-CTNG-01");
    expect(candidates.manufacturerName?.value).toBe("Neckar Diagnostics GmbH");
    expect(candidates.srn?.value).toBe("XX-MF-000000001-TEST");
    expect(candidates.deviceClass?.value).toBe("C");
    expect(candidates.classificationRule?.value).toBe("Annex VIII, Rule 3(a)");
    expect(candidates.nbNumber?.value).toBe("9999");
    expect(candidates.certificateNumber?.value).toBe("TEST-CERT-2026-0042");
    expect(candidates.conformityRoute?.value).toBe("Annex IX, Chapters I and III");
    expect(candidates.basicUdiDi?.quote).toContain("Basic UDI-DI");
  });

  it("keeps the DoC's planted errors verbatim (never normalised)", async () => {
    const { candidates } = await candidatesFor("v1/12_ND-QA-901_EU_DoC_draft.docx");
    expect(candidates.basicUdiDi?.value).toBe("TEST-BUDI-NDX-CTNG-1");
    expect(candidates.classificationRule?.value).toBe("Annex VIII, Rule 3(b)");
    expect(candidates.nbNumber?.value).toBe("9990");
    expect(candidates.certificateNumber?.value).toBe("TEST-CERT-2026-0024");
    expect(candidates.tradeName?.value).toBe("NeckarAmp CT/NG PCR Assay");
  });

  it("matches the answer key truth values by majority and lists the conflicts", async () => {
    const docs = await Promise.all(
      [
        "v1/01_ND-TD-101_Device_description_and_specification.docx",
        "v1/08_ND-LB-202_Label_text.docx",
        "v1/11_ND-SSP-801_SSP.docx",
        "v1/12_ND-QA-901_EU_DoC_draft.docx",
        "v2/11_ND-SSP-801_SSP_v2.docx",
        "v2/12_ND-QA-901_EU_DoC_draft_v2.docx",
      ].map(candidatesFor)
    );
    const merged = mergeScopeCandidates(docs);
    expect(merged.basicUdiDi?.value).toBe("TEST-BUDI-NDX-CTNG-01");
    expect(merged.basicUdiDi?.alternatives.map((a) => a.value).sort()).toEqual([
      "TEST-BUDI-NDX-CTNG-1",
      "TEST-BUDI-NDX-CTNG-O1",
    ]);
    expect(merged.deviceClass?.value).toBe("C");
    expect(merged.deviceClass?.alternatives).toEqual([{ value: "B", filename: "11_ND-SSP-801_SSP.docx" }]);
    expect(merged.tradeName?.value).toBe("NeckarAmp CT/NG Real-Time PCR Kit");
    expect(merged.nbNumber?.value).toBe("9999");
    expect(merged.certificateNumber?.value).toBe("TEST-CERT-2026-0042");
    expect(merged.variants?.value.map((v) => [v.catalogueNumber, v.udiDi])).toEqual([
      ["NDX-CTNG-96", "TEST-UDIDI-0000000000096"],
      ["NDX-CTNG-48", "TEST-UDIDI-0000000000048"],
    ]);
    expect(merged.variants?.alternatives.map((a) => a.value)).toEqual([
      "NDX-CTNG-24 (TEST-UDIDI-0000000000024)",
    ]);
  });
});

describe("MDR scope (plan 2, P16)", () => {
  it("keeps MDR classes, flags and legacy statuses only on a medical device", () => {
    const md = parseStoredScope({ product: "md", deviceClass: "IIb", flags: ["implantable", "sterile", "self_test"], legacyStatus: "mdr_iii_iib_implantable" });
    expect(md).toMatchObject({ deviceClass: "IIb", flags: ["implantable", "sterile"], legacyStatus: "mdr_iii_iib_implantable" });
    const ivd = parseStoredScope({ product: "ivd", deviceClass: "IIb", flags: ["implantable", "self_test"], legacyStatus: "mdr_other_certified" });
    expect(ivd).toMatchObject({ deviceClass: null, flags: ["self_test"], legacyStatus: "none" });
  });

  it("checks an MDR device against the MDR and asks for a notified body except for plain class I", () => {
    const base = { ...EMPTY_DOSSIER_SCOPE, product: "md" as const, manufacturerName: "M", basicUdiDis: ["B"], classificationRule: "Rule 8" };
    expect(activeFrameworks(base)).toEqual(["mdr"]);
    expect(missingRequiredScopeFields({ ...base, deviceClass: "I" })).toEqual([]);
    expect(missingRequiredScopeFields({ ...base, deviceClass: "Is" })).toEqual(["Notified body number"]);
  });
});
