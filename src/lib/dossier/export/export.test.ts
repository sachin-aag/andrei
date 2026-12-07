import ExcelJS from "exceljs";
import { PDFDocument, StandardFonts } from "pdf-lib";
import { describe, expect, it } from "vitest";
import type { DossierFindingDto, DossierSnapshotDto } from "@/lib/dossier/dto";
import { buildDossierPdf, pdfSafeText } from "@/lib/dossier/export/pdf";
import { buildDossierXlsx } from "@/lib/dossier/export/xlsx";
import { MOCK_DOSSIER_SCOPE } from "@/lib/dossier/eval/mock-dossier";
import { buildMatrix } from "@/lib/dossier/matrix";
import { computeReadiness, READINESS_SCHEMES, sortGapsFirst } from "@/lib/dossier/readiness";
import { applicabilityScopeOf } from "@/lib/dossier/scope";
import type { DossierReportData } from "@/lib/dossier/server/report";

const snapshot: DossierSnapshotDto = {
  id: "s2", seq: 2, label: "NB submission", status: "complete", error: null, createdAt: "2026-12-05T10:00:00.000Z", completedAt: null,
  createdByName: "Test Engineer", fileCount: 13, ruleSetVersion: "r", catalogueVersion: "c", modelId: "m", checkRuns: [], versionIds: ["v1"], scope: MOCK_DOSSIER_SCOPE,
};
const finding = (over: Partial<DossierFindingDto>): DossierFindingDto => ({
  id: "f1", subjectKey: "CT", checkId: "C-11", checkLabel: "Analytical performance", severity: "high", kind: "inconsistent", method: "llm", needsExpert: false,
  title: "ND-SSP-801 states CT LoD 5 IFU/mL; ND-AP-611 reports 10 IFU/mL", message: "Store at −25 °C → 2–8 °C, ≥ 95 %, 10 µL ✓ Σ", referenceValue: "10 IFU/mL",
  citations: [{ versionId: "v1", docNumber: "ND-SSP-801", filename: "ssp.docx", section: "5.2 Analytical performance", quote: "LoD CT\n5 IFU/mL", role: "deviation" }],
  docNumbers: ["ND-SSP-801"], catalogueRefs: [{ ref: "PE-1.2.3", id: "PE-1.2.3", framework: "ivdr", requirement: "", sourceRef: "", link: "" }], state: "open", reviewerName: null, reviewNote: null, reviewedAt: null, change: "new", fixVersionIds: [], resolution: null, markets: ["eu"],
  ...over,
});

const report = (): DossierReportData => ({
  dossier: { id: "d", name: "NeckarAmp CT/NG" },
  scope: MOCK_DOSSIER_SCOPE,
  scopeConfirmed: true,
  snapshot,
  isLatest: true,
  findings: [finding({}), finding({ id: "f2", checkId: "C-13", subjectKey: "row:15", title: "GSPR 15 is marked N/A with no justification", severity: "medium", state: "rejected", reviewerName: "A", reviewNote: "Covered" })],
  checks: [],
  slots: [{ key: "ifu", label: "IFU", group: "labelling", impact: 1, applicability: "required", state: "present", reason: null, files: [{ versionId: "v1", filename: "ifu.docx", sectionAnchor: null }] }],
  readiness: computeReadiness([{ key: "ifu", state: "present" }, { key: "pmpf", state: "missing" }], [], new Map()),
  readinessViews: [{ market: "eu", title: "Notified body readiness", areas: computeReadiness([{ key: "ifu", state: "present" }, { key: "pmpf", state: "missing" }], [], new Map()) }],
  documents: [],
  diff: { snapshots: [], from: null, to: null, diff: null },
  attestations: [{ id: "a", snapshotId: "s2", signerName: "M. Muster", meaning: "reviewed", statement: "I reviewed S2.", contentHash: "abc", findingCounts: {}, signedAt: "2026-12-05T11:00:00.000Z" }],
  gspr: { docNumber: "ND-TD-401", rows: [{ key: "15", label: "15", applies: "N/A", evidence: "", justification: "", findings: ["GSPR 15 is marked N/A with no justification"] }] },
});

describe("gap report exports", () => {
  it("writes a workbook with summary, findings (quoted), readiness, slots and the GSPR checklist", async () => {
    const { buffer, filename } = await buildDossierXlsx(report());
    expect(filename).toBe("NeckarAmp_CT_NG_S2_gap_report.xlsx");
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(buffer as unknown as ArrayBuffer);
    expect(workbook.worksheets.map((w) => w.name)).toEqual(["Summary", "Findings", "Readiness", "Documents by slot", "GSPR checklist"]);
    const findings = workbook.getWorksheet("Findings")!;
    expect(findings.getRow(2).getCell(8).value).toContain('ND-SSP-801 §5.2 Analytical performance: "LoD CT\n5 IFU/mL"');
    expect(findings.getRow(3).getCell(13).value).toBe("Rejected");
    expect(findings.getRow(2).getCell(3).value).toBe("Inconsistency");
  });

  it("adds an eSTAR column and the eSTAR readiness view for the US market", async () => {
    const base = report();
    const usFinding = { ...base.findings[0]!, checkId: "US-02", markets: ["us" as const], docNumbers: ["ND-US-004"] };
    const { buffer } = await buildDossierXlsx({
      ...base,
      findings: [usFinding],
      documents: [{ versionId: "v4", docNumber: "ND-US-004", title: "SE comparison", filename: "se.docx", revision: "1", issueDate: null, slots: ["us_se_comparison"], sha256: "x" }] as unknown as typeof base.documents,
      readinessViews: [
        ...base.readinessViews,
        { market: "us", title: "FDA eSTAR readiness", areas: computeReadiness([{ key: "us_se_comparison", state: "present" }], [], new Map(), READINESS_SCHEMES.us) },
      ],
    });
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(buffer as unknown as ArrayBuffer);
    const findings = workbook.getWorksheet("Findings")!;
    const header = (findings.getRow(1).values as string[]).filter(Boolean);
    expect(header).toContain("eSTAR section");
    expect(findings.getRow(2).getCell(header.indexOf("eSTAR section") + 1).value).toBe("Predicates and substantial equivalence");
    const views = new Set(workbook.getWorksheet("Readiness")!.getColumn(1).values.slice(2));
    expect(views).toEqual(new Set(["Notified body readiness", "FDA eSTAR readiness"]));
  });

  it("puts eSTAR sections with gaps first", () => {
    const areas = sortGapsFirst(computeReadiness([{ key: "labels", state: "missing" }, { key: "us_cover_letter", state: "present" }], [], new Map(), READINESS_SCHEMES.us));
    expect(areas[0]!.key).toBe("estar_labeling");
  });

  it("writes a PDF even when quotes hold characters the standard fonts cannot encode", async () => {
    const { buffer } = await buildDossierPdf(report());
    const pdf = await PDFDocument.load(buffer);
    expect(pdf.getPageCount()).toBeGreaterThan(0);
    const font = await (await PDFDocument.create()).embedFont(StandardFonts.Helvetica);
    expect(pdfSafeText(font, "−25 °C → ≥ 10 µL ✓ 漢")).toBe("-25 °C -> >= 10 µL Y ?");
  });
});

describe("readiness and matrix", () => {
  it("reports per area without a score: missing documents and open high findings are gaps", () => {
    const areas = computeReadiness(
      [{ key: "ifu", state: "present" }, { key: "labels", state: "present" }, { key: "pmpf", state: "missing" }],
      [{ checkId: "C-11", severity: "high", state: "open", docNumbers: ["ND-SSP-801"] }],
      new Map([["ND-SSP-801", ["ssp"]]])
    );
    const byKey = new Map(areas.map((a) => [a.key, a]));
    expect(byKey.get("a2_2")).toMatchObject({ status: "gaps", open: { high: 1, medium: 0, low: 0 }, slots: { present: 2 } });
    expect(byKey.get("a3")).toMatchObject({ status: "gaps", slots: { missing: 1, missingKeys: ["pmpf"] } });
    expect(byKey.get("a2_3")?.status).toBe("empty");
  });

  it("places evidence by slot and findings by requirement and document", () => {
    const matrix = buildMatrix(
      applicabilityScopeOf(MOCK_DOSSIER_SCOPE),
      ["ivdr"],
      [
        { key: "ifu", docNumber: "ND-LB-201", title: "IFU", slots: ["ifu"] },
        { key: "ssp", docNumber: "ND-SSP-801", title: "SSP", slots: ["ssp"] },
      ],
      [{ id: "f", checkId: "C-06", title: "IFU claims rectal swabs", severity: "high", state: "open", docNumbers: ["ND-LB-201"], catalogueRefs: ["G-20.4.1(c)(vi), (q)"] }]
    );
    const row = matrix.rows.find((r) => r.cells[0]!.findings.length > 0)!;
    expect(row.id.startsWith("G-20.4.1")).toBe(true);
    expect(row.cells[0]!.evidence).toBe(true);
    expect(matrix.rows.some((r) => r.cells[1]!.evidence)).toBe(true);
    expect(matrix.rows.every((r) => r.applicability !== ("not_applicable" as string))).toBe(true);
  });
});
