import ExcelJS from "exceljs";
import { findingKindLabel, formatRequirementRefs, snapshotName } from "@/lib/dossier/dto";
import { MARKET_LABEL } from "@/lib/dossier/frameworks";
import { areaOfFinding, ESTAR_AREAS } from "@/lib/dossier/readiness";
import type { DossierReportData } from "@/lib/dossier/server/report";
import { reportFileStem, reportDisclaimer, SEVERITY_LABEL, STATE_LABEL, scopeRows } from "@/lib/dossier/export/shared";

/** Spreadsheet clients run cell values that start like formulas; quote them. */
const safe = (value: string | null | undefined) => {
  const text = value ?? "";
  return /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
};

const HEADER_FILL: ExcelJS.Fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFE8ECF2" } };

function sheet(workbook: ExcelJS.Workbook, name: string, columns: { header: string; key: string; width: number }[]) {
  const ws = workbook.addWorksheet(name, { views: [{ state: "frozen", ySplit: 1 }] });
  ws.columns = columns;
  const header = ws.getRow(1);
  header.font = { bold: true };
  header.fill = HEADER_FILL;
  header.alignment = { vertical: "middle" };
  return ws;
}

const wrap = (ws: ExcelJS.Worksheet) => {
  ws.eachRow((row, index) => {
    if (index > 1) row.alignment = { vertical: "top", wrapText: true };
  });
};

/** Gap report workbook: summary, findings with quotes, readiness, slots, GSPR checklist, changes since the previous snapshot. */
export async function buildDossierXlsx(report: DossierReportData): Promise<{ buffer: Buffer; filename: string }> {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = "Andrei";
  workbook.created = new Date();
  const { snapshot } = report;

  // Summary
  const summary = workbook.addWorksheet("Summary");
  summary.columns = [
    { key: "label", width: 30 },
    { key: "value", width: 90 },
  ];
  const add = (label: string, value: string) => {
    const row = summary.addRow({ label, value: safe(value) });
    row.getCell(1).font = { bold: true };
    row.alignment = { vertical: "top", wrapText: true };
  };
  summary.addRow({ label: `Gap report: ${report.dossier.name}` }).font = { bold: true, size: 14 };
  summary.addRow({});
  add("Snapshot", `${snapshotName(snapshot)}, frozen ${new Date(snapshot.createdAt).toISOString().slice(0, 16).replace("T", " ")} UTC${snapshot.createdByName ? ` by ${snapshot.createdByName}` : ""}`);
  add("Files in snapshot", String(snapshot.fileCount));
  add("Rule set / catalogue / model", `${snapshot.ruleSetVersion} / ${snapshot.catalogueVersion} / ${snapshot.modelId ?? "none (AI checks skipped)"}`);
  add("Findings", `${report.findings.length} (${report.findings.filter((f) => f.state === "open").length} not yet reviewed)`);
  if (report.attestations[0]) {
    const a = report.attestations[0];
    add("Attested", `${a.signerName}, ${a.signedAt.slice(0, 16).replace("T", " ")} UTC: ${a.statement} (content hash ${a.contentHash.slice(0, 16)}…)`);
  } else {
    add("Attested", "Not attested");
  }
  summary.addRow({});
  summary.addRow({ label: "Scope" }).font = { bold: true };
  for (const [label, value] of scopeRows(report.scope)) add(label, value);
  summary.addRow({});
  summary.addRow({ label: "Findings per check" }).font = { bold: true };
  for (const check of report.checks.filter((c) => c.findings > 0 || c.error || c.skipped)) {
    add(
      `${check.checkId} ${check.label}`,
      check.findings > 0
        ? `${check.findings} (high ${check.bySeverity.high}, medium ${check.bySeverity.medium}, low ${check.bySeverity.low})${check.error ? `. Partly failed: ${check.error}` : ""}`
        : check.error
          ? `Failed: ${check.error}`
          : `Did not run: ${check.skipped}`
    );
  }
  summary.addRow({});
  add("Note", reportDisclaimer(report.scope));

  // Findings
  // US market: each finding's eSTAR section (plan 2, P14).
  const usOn = report.readinessViews.some((v) => v.market === "us");
  const docSlots = new Map(report.documents.filter((d) => d.docNumber).map((d) => [d.docNumber!, d.slots]));
  const estarLabel = (f: DossierReportData["findings"][number]) => {
    const key = areaOfFinding({ checkId: f.checkId, subjectKey: f.subjectKey, severity: f.severity, state: f.state, docNumbers: f.docNumbers }, docSlots, ESTAR_AREAS);
    return ESTAR_AREAS.find((a) => a.key === key)?.label ?? "";
  };
  const findings = sheet(workbook, "Findings", [
    { header: "Check", key: "check", width: 9 },
    { header: "Severity", key: "severity", width: 10 },
    { header: "Kind", key: "kind", width: 18 },
    { header: "Market", key: "market", width: 10 },
    ...(usOn ? [{ header: "eSTAR section", key: "estar", width: 30 }] : []),
    { header: "Finding", key: "title", width: 60 },
    { header: "Detail", key: "message", width: 70 },
    { header: "Reference value", key: "reference", width: 26 },
    { header: "Where it differs (quoted)", key: "deviation", width: 70 },
    { header: "Compared with (quoted)", key: "comparison", width: 70 },
    { header: "Requirements", key: "refs", width: 26 },
    { header: "Method", key: "method", width: 14 },
    { header: "Change", key: "change", width: 11 },
    { header: "Review", key: "state", width: 14 },
    { header: "Reviewer / reason", key: "review", width: 50 },
  ]);
  const quote = (c: DossierReportData["findings"][number]["citations"][number]) =>
    `${c.docNumber ?? c.filename}${c.section ? ` §${c.section}` : ""}: "${c.excerpt ? c.quote.split("\n").join(" · ") : c.quote}"`;
  for (const f of report.findings) {
    findings.addRow({
      check: f.checkId,
      severity: SEVERITY_LABEL[f.severity],
      kind: findingKindLabel(f.kind),
      market: f.markets.map((m) => MARKET_LABEL[m]).join(" + "),
      ...(usOn ? { estar: f.markets.includes("us") ? estarLabel(f) : "" } : {}),
      title: safe(f.title),
      message: safe(f.message),
      reference: safe(f.referenceValue),
      deviation: safe(f.citations.filter((c) => c.role === "deviation").map(quote).join("\n")),
      comparison: safe(f.citations.filter((c) => c.role !== "deviation").map(quote).join("\n")),
      refs: formatRequirementRefs(f.catalogueRefs),
      method: f.method === "llm" ? "AI-assisted" : "Rule",
      change: f.change ? { new: "New", reopened: "Reopened", still_open: "Still open" }[f.change] : "",
      state: STATE_LABEL[f.state],
      review: safe([f.reviewerName, f.reviewNote].filter(Boolean).join(": ")),
    });
  }
  findings.autoFilter = { from: "A1", to: { row: 1, column: findings.columnCount } };
  wrap(findings);

  // Readiness
  const readiness = sheet(workbook, "Readiness", [
    { header: "View", key: "view", width: 24 },
    { header: "Area", key: "area", width: 16 },
    { header: "", key: "label", width: 50 },
    { header: "Slots present", key: "present", width: 13 },
    { header: "Missing", key: "missing", width: 10 },
    { header: "Not applicable", key: "na", width: 14 },
    { header: "Open high", key: "high", width: 10 },
    { header: "Open medium", key: "medium", width: 12 },
    { header: "Open low", key: "low", width: 10 },
    { header: "Status", key: "status", width: 14 },
  ]);
  for (const view of report.readinessViews) for (const area of view.areas) {
    readiness.addRow({
      view: view.title,
      area: area.ref,
      label: area.label,
      present: area.slots.present,
      missing: area.slots.missing,
      na: area.slots.notApplicable,
      high: area.open.high,
      medium: area.open.medium,
      low: area.open.low,
      status: { gaps: "Gaps", to_review: "To review", ready: "No open gaps", empty: "—" }[area.status],
    });
  }

  // Slots
  const slots = sheet(workbook, "Documents by slot", [
    { header: "Slot", key: "slot", width: 46 },
    { header: "State", key: "state", width: 18 },
    { header: "Files / reason", key: "files", width: 80 },
  ]);
  for (const slot of report.slots) {
    slots.addRow({
      slot: slot.label,
      state: { present: "Present", queued: "To confirm", missing: "Missing", missing_confirmed: "Missing", not_applicable: "Not applicable" }[slot.state],
      files: safe(slot.state === "not_applicable" ? (slot.reason ?? "") : slot.files.map((f) => f.filename + (f.sectionAnchor ? ` (${f.sectionAnchor})` : "")).join("\n")),
    });
  }
  wrap(slots);

  // GSPR checklist export
  if (report.gspr) {
    const gspr = sheet(workbook, "GSPR checklist", [
      { header: "GSPR", key: "label", width: 24 },
      { header: "Applies", key: "applies", width: 9 },
      { header: "Evidence (as written)", key: "evidence", width: 50 },
      { header: "Justification if N/A", key: "justification", width: 40 },
      { header: "Open findings on this row", key: "findings", width: 70 },
    ]);
    for (const row of report.gspr.rows) {
      const added = gspr.addRow({
        label: safe(row.label),
        applies: row.applies,
        evidence: safe(row.evidence),
        justification: safe(row.justification),
        findings: safe(row.findings.join("\n")),
      });
      if (row.findings.length > 0) added.getCell("findings").font = { color: { argb: "FFB91C1C" } };
    }
    wrap(gspr);
  }

  // Changes since the previous snapshot
  const diff = report.diff.diff;
  if (diff && report.diff.from) {
    const changes = sheet(workbook, `Changes since ${snapshotName(report.diff.from).slice(0, 12)}`.slice(0, 31), [
      { header: "Change", key: "change", width: 14 },
      { header: "Check", key: "check", width: 9 },
      { header: "Finding", key: "title", width: 80 },
      { header: "Closed by", key: "closedBy", width: 40 },
    ]);
    for (const v of diff.verified) {
      changes.addRow({
        change: "Verified",
        check: v.finding.checkId,
        title: safe(v.finding.title),
        closedBy: v.closedBy.map((c) => `${c.docNumber} rev ${c.fromRevision ?? "?"} → rev ${c.toRevision ?? "?"}`).join(", "),
      });
    }
    for (const f of diff.reopened) changes.addRow({ change: "Reopened", check: f.checkId, title: safe(f.title) });
    for (const f of diff.added) changes.addRow({ change: "New", check: f.checkId, title: safe(f.title) });
    for (const s of diff.stillOpen) changes.addRow({ change: "Still open", check: s.finding.checkId, title: safe(s.finding.title) });
    wrap(changes);
  }

  const buffer = Buffer.from(await workbook.xlsx.writeBuffer());
  return { buffer, filename: `${reportFileStem(report)}.xlsx` };
}
