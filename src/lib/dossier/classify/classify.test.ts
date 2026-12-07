import { describe, expect, it } from "vitest";
import { requiredSlots } from "@/lib/dossier/catalogue/slots";
import {
  compareRevisions,
  extractDocControl,
  normalizeDocDate,
  normalizeRevision,
} from "@/lib/dossier/classify/doc-control";
import { parseIndexRegister } from "@/lib/dossier/classify/index-register";
import { runOnboardingPipeline } from "@/lib/dossier/classify/pipeline";
import { docNumberPrefix, suggestSlots } from "@/lib/dossier/classify/slot-rules";
import { runLiveOnboarding } from "@/lib/dossier/eval/live-onboarding";
import { MOCK_DOSSIER_SLOT_LABELS } from "@/lib/dossier/eval/mock-dossier";
import { scoreOnboarding } from "@/lib/dossier/eval/score-onboarding";

const text = (body: string, headers = "") => ({ body, headers, firstPage: body, source: "docx" as const });

describe("doc control", () => {
  it("normalises dates and revisions", () => {
    expect(normalizeDocDate("2026-09-15")).toBe("2026-09-15");
    expect(normalizeDocDate("15.09.2026")).toBe("2026-09-15");
    expect(normalizeDocDate("Date of issue: 20 Nov 2026 | Revision E")).toBe("2026-11-20");
    expect(normalizeDocDate("—")).toBeNull();
    expect(normalizeRevision("Rev. C")).toBe("C");
    expect(normalizeRevision("Revision 0.4")).toBe("0.4");
    expect(normalizeRevision("D")).toBe("D");
  });

  it("orders revisions by kind", () => {
    expect(compareRevisions("0.3", "0.4")).toBe(-1);
    expect(compareRevisions("10", "9")).toBe(1);
    expect(compareRevisions("C", "E")).toBe(-1);
    expect(compareRevisions("Z", "AA")).toBe(-1);
    expect(compareRevisions("C", "3")).toBeNull();
  });

  it("reads the control table first, then header, body and filename", () => {
    const control = extractDocControl(
      "05_ND-PE-602_Performance_evaluation_report.docx",
      text("Performance evaluation report\nField\nValue\nDocument ID\nND-PE-602\nRevision\n1\nDate of issue\n2026-09-10\nApproved by\nM. Muster")
    );
    expect(control).toMatchObject({
      docNumber: "ND-PE-602",
      revision: "1",
      issueDate: "2026-09-10",
      title: "Performance evaluation report",
      approver: "M. Muster",
      conflicts: [],
    });
  });

  it("reads the IFU revision from the Word page header (no control table)", () => {
    const control = extractDocControl(
      "07_ND-LB-201_Instructions_for_use.docx",
      text("Instructions for use\nNeckarAmp CT/NG Real-Time PCR Kit", "Neckar Diagnostics GmbH (fictional) | ND-LB-201 | Instructions for use | Rev. C")
    );
    expect(control).toMatchObject({ docNumber: "ND-LB-201", revision: "C", issueDate: null, title: "Instructions for use" });
  });

  it("surfaces filename vs header disagreements instead of guessing", () => {
    const control = extractDocControl(
      "IFU_ND-LB-201_rev_D.docx",
      text("Instructions for use", "Company | ND-LB-201 | Instructions for use | Rev. C | 2026-09-15")
    );
    expect(control.revision).toBe("C");
    expect(control.conflicts).toEqual([{ field: "revision", values: { header: "C", filename: "D" } }]);
  });
});

describe("index register", () => {
  it("parses Word table rows one cell per line and skips non-register rows", () => {
    const entries = parseIndexRegister(
      [
        "Doc ID", "Title", "Current rev.", "Date of issue", "Annex/Article",
        "ND-TD-000", "Technical documentation index", "3", "2026-10-20", "—",
        "ND-LB-201", "Instructions for use", "D", "2026-09-15", "Annex II 2 / Annex I 20.4",
        "ND-QA-901", "EU declaration of conformity (draft)", "0.3", "2026-09-30", "Annex IV",
        "Record ID", "Title", "Note",
        "ND-PE-621", "Clinical performance study report CPS-01", "Summarised in ND-PE-602 §5",
      ].join("\n")
    );
    expect(entries.map((e) => [e.docNumber, e.revision, e.issueDate, e.reference])).toEqual([
      ["ND-TD-000", "3", "2026-10-20", null],
      ["ND-LB-201", "D", "2026-09-15", "Annex II 2 / Annex I 20.4"],
      ["ND-QA-901", "0.3", "2026-09-30", "Annex IV"],
    ]);
  });
});

describe("slot rules", () => {
  const base = { relativePath: "dossier/x.docx", body: "", register: null, learnedPatterns: [] };

  it("auto-accepts a title + filename match with the title as evidence", () => {
    const [ifu] = suggestSlots({ ...base, filename: "07_IFU.docx", title: "Instructions for use", docNumber: null });
    expect(ifu).toMatchObject({ slot: "ifu", evidenceQuote: "Instructions for use" });
    expect(ifu!.confidence).toBeGreaterThanOrEqual(0.9);
  });

  it("sorts MDR documents into MDR slots, and never into a slot of the other device type", () => {
    const cases: [string, string, string][] = [
      ["CER.docx", "Clinical evaluation report", "cer"],
      ["CEP.docx", "Clinical evaluation plan", "cep"],
      ["PMCF.docx", "PMCF plan", "pmcf"],
      ["SSCP.docx", "Summary of safety and clinical performance", "sscp"],
      ["Implant_card.docx", "Implant card and patient information", "implant_card"],
      ["BEP.docx", "Biological evaluation report", "biological_evaluation"],
      ["Steri.docx", "Sterilisation and packaging validation", "sterilisation_validation"],
      ["Shelf.docx", "Shelf life and ageing study report", "shelf_life"],
      ["SW.docx", "Software lifecycle documentation (IEC 62304)", "software_lifecycle"],
      ["UE.docx", "Usability engineering file", "usability"],
      ["Bench.docx", "Bench testing report", "preclinical_testing"],
    ];
    for (const [filename, title, slot] of cases) {
      const suggestions = suggestSlots({ ...base, filename, title, docNumber: null, product: "md" });
      expect(suggestions.map((s) => s.slot), title).toEqual([slot]);
    }
    expect(suggestSlots({ ...base, filename: "s.docx", title: "Shelf-life study report", docNumber: null, product: "md" }).map((s) => s.slot)).toEqual(["shelf_life"]);
    // Titles from a real MDR dossier (QA on PR 519) that used to stay unclassified.
    expect(suggestSlots({ ...base, filename: "s.docx", title: "Shelf life and lifetime report", docNumber: null, product: "md" }).map((s) => s.slot)).toEqual(["shelf_life"]);
    expect(suggestSlots({ ...base, filename: "d.docx", title: "Design and manufacturing information", docNumber: null, product: "md" }).map((s) => s.slot).sort()).toEqual(["design", "manufacturing"]);
    expect(suggestSlots({ ...base, filename: "s.docx", title: "Shelf-life study report", docNumber: null }).map((s) => s.slot)).toEqual(["stability"]);
    expect(suggestSlots({ ...base, filename: "p.docx", title: "Performance evaluation report", docNumber: null, product: "md" })).toEqual([]);
  });

  it("sorts US submission documents by title and filename", () => {
    const cases: [string, string, string][] = [
      ["01_Cover_letter.docx", "Cover letter", "us_cover_letter"],
      ["02_Form_FDA_3881.docx", "Indications for Use (Form FDA 3881)", "us_indications_form"],
      ["03_510k_Summary.docx", "510(k) Summary", "us_510k_summary"],
      ["04_SE_comparison.docx", "Substantial equivalence comparison", "us_se_comparison"],
      ["05_Truthful_and_accurate.docx", "Truthful and accurate statement", "us_truthful_accurate"],
      ["06_Cybersecurity.docx", "Software documentation and cybersecurity", "us_software_cyber"],
    ];
    for (const [filename, title, slot] of cases) {
      expect(suggestSlots({ ...base, filename, title, docNumber: null })[0], title).toMatchObject({ slot });
    }
  });

  it("queues a title-only match and drops a filename-only one", () => {
    expect(suggestSlots({ ...base, filename: "scan_0042.pdf", title: "EU declaration of conformity", docNumber: null })[0]!.confidence).toBeLessThan(0.9);
    expect(suggestSlots({ ...base, filename: "IFU_final.pdf", title: null, docNumber: null })).toEqual([]);
  });

  it("adds identity slots from device description sections, but not from a PER", () => {
    const dd = suggestSlots({
      ...base,
      filename: "Device_description.docx",
      title: "Device description and specification",
      docNumber: null,
      body: "2 Intended purpose\n3 Classification rationale\n5 Variants and UDI-DIs (Annex II 1.1(l))",
    });
    expect(dd.map((s) => s.slot)).toEqual(["device_description", "udi_register", "intended_purpose", "classification_rationale"]);
    expect(dd.find((s) => s.slot === "udi_register")?.sectionAnchor).toBe("5 Variants and UDI-DIs (Annex II 1.1(l))");

    const per = suggestSlots({
      ...base,
      filename: "PER.docx",
      title: "Performance evaluation report",
      docNumber: null,
      body: "3 Scientific validity\n5 Clinical performance (CPS-01)",
    });
    expect(per.map((s) => s.slot)).toEqual(["per"]);
  });

  it("uses the index register's title and Annex reference as a signal", () => {
    const [label] = suggestSlots({
      ...base,
      filename: "ND-LB-202.docx",
      title: null,
      docNumber: "ND-LB-202",
      register: { docNumber: "ND-LB-202", title: "Label text", revision: "B", issueDate: null, reference: "Annex II 2 / Annex I 20.2" },
    });
    expect(label).toMatchObject({ slot: "labels", signals: ["register"] });
  });

  it("ignores learned prefixes shared by several document types", () => {
    expect(docNumberPrefix("ND-LB-201")).toBe("ND-LB-");
    const shared = suggestSlots({
      ...base,
      filename: "ND-TD-777.pdf",
      title: null,
      docNumber: "ND-TD-777",
      learnedPatterns: [
        { pattern: "ND-TD-", slotKey: "dossier_index" },
        { pattern: "ND-TD-", slotKey: "gspr_checklist" },
      ],
    });
    expect(shared).toEqual([]);
  });
});

describe("slots by market", () => {
  const ivd = { deviceClass: "C" as const, flags: [] };
  it("an EU-only dossier has no US slots; a US-only dossier has no EU-only slots", () => {
    const eu = requiredSlots(ivd).map((s) => s.key);
    expect(eu.some((key) => key.startsWith("us_"))).toBe(false);
    expect(eu).toContain("eu_doc");
    const us = requiredSlots({ ...ivd, markets: ["us"], usPathway: "510k" }).map((s) => s.key);
    expect(us).toEqual(expect.arrayContaining(["us_indications_form", "us_510k_summary", "us_se_comparison", "ifu", "labels", "risk_management"]));
    expect(us).not.toContain("eu_doc");
    expect(us).not.toContain("gspr_checklist");
    expect(us).not.toContain("us_software_cyber");
  });

  it("510(k)-only slots drop out for a De Novo; software adds the cybersecurity slot", () => {
    const deNovo = requiredSlots({ ...ivd, markets: ["us"], usPathway: "de_novo", flags: ["software"] }).map((s) => s.key);
    expect(deNovo).not.toContain("us_510k_summary");
    expect(deNovo).toContain("us_software_cyber");
  });
});

describe("onboarding pipeline on the mock dossier", () => {
  const required = requiredSlots({ deviceClass: "C", flags: [] }).map((s) => s.key);

  it("meets every Module 2 target on v1 and queues the IFU revision conflict", async () => {
    const { predictions, result } = await runLiveOnboarding("v1");
    const score = scoreOnboarding(MOCK_DOSSIER_SLOT_LABELS, predictions, "v1", required);
    expect(score).toMatchObject({
      autoAcceptPrecision: 1,
      slotMacroF1: 1,
      falseMissingRate: 0,
      falsePresentRate: 0,
      metadata: { docNumber: 1, revision: 1, issueDate: 1 },
      currentRevisionAccuracy: 1,
    });
    expect(score.autoAcceptRate).toBeGreaterThanOrEqual(0.7);
    expect(result.conflicts.map((c) => [c.kind, c.docNumber, c.detail])).toEqual([
      ["revision_conflict", "ND-LB-201", "File revision C; index ND-TD-000 rev 3 lists rev D (2026-09-15)."],
    ]);
    expect(result.register?.entries).toHaveLength(13);
  });

  it("makes v2 revisions current and reads the register from index rev 4", async () => {
    const { predictions, result } = await runLiveOnboarding("v1+v2");
    const score = scoreOnboarding(MOCK_DOSSIER_SLOT_LABELS, predictions, "v1+v2", required);
    expect(score.currentRevisionAccuracy).toBe(1);
    expect(result.conflicts).toEqual([]);
    expect(result.register?.versionId).toBe("v2/00_ND-TD-000_Document_index_v2.docx");
    expect(result.documents.find((d) => d.docNumber === "ND-LB-201")?.versionIds).toEqual([
      "v1/07_ND-LB-201_Instructions_for_use.docx",
      "v2/07_ND-LB-201_Instructions_for_use_v2.docx",
    ]);
  });

  it("flags near-duplicates and documents for another device", () => {
    const file = (id: string, body: string, sha: string) => ({
      id,
      filename: `${id}.docx`,
      relativePath: `d/${id}.docx`,
      sha256: sha,
      uploadedAt: "2026-12-01T00:00:00.000Z",
      text: text(body),
    });
    const result = runOnboardingPipeline({
      files: [
        file("a", "Label text\nDocument ID\nXY-LB-001\nRevision\nB", "1"),
        file("b", "Label text\nDocument ID\nXY-LB-001\nRevision\nB", "2"),
        file("c", "Device description\nBasic UDI-DI\nOTHER-DEVICE-99", "3"),
      ],
      scope: { basicUdiDis: ["TEST-BUDI-NDX-CTNG-01"], tradeName: "NeckarAmp" },
      learnedPatterns: [],
    });
    expect(result.conflicts.map((c) => c.kind).sort()).toEqual(["near_duplicate", "out_of_scope"]);
  });
});
