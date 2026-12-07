import { PDFDocument, rgb, StandardFonts, type PDFFont, type PDFPage } from "pdf-lib";
import { findingKindLabel, formatRequirementRefs, snapshotName } from "@/lib/dossier/dto";
import { activeMarkets, MARKET_LABEL } from "@/lib/dossier/frameworks";
import type { DossierReportData } from "@/lib/dossier/server/report";
import { reportFileStem, reportDisclaimer, SEVERITY_LABEL, STATE_LABEL, scopeRows } from "@/lib/dossier/export/shared";

/**
 * PDF gap report (P8): the same content as the workbook, for reading and
 * sending. Standard fonts only cover WinAnsi; other characters are spelled
 * out or replaced so a quote never breaks the file.
 */

const A4 = { width: 595.28, height: 841.89 };
const MARGIN = 50;
const INK = rgb(0.1, 0.12, 0.16);
const MUTED = rgb(0.42, 0.45, 0.5);
const RULE = rgb(0.85, 0.87, 0.9);
const SEVERITY_INK = { high: rgb(0.73, 0.11, 0.11), medium: rgb(0.7, 0.45, 0.05), low: rgb(0.12, 0.4, 0.62) } as const;

const REPLACEMENTS: Record<string, string> = {
  "→": "->",
  "←": "<-",
  "≥": ">=",
  "≤": "<=",
  "−": "-",
  "‑": "-",
  "×": "x",
  "Σ": "Sum",
  "µ": "µ",
  "μ": "µ",
  "≈": "~",
  "✓": "Y",
  "\u00a0": " ",
  "\u202f": " ",
  "\u2009": " ",
};

export function pdfSafeText(font: PDFFont, text: string, cache = new Map<string, string>()): string {
  let out = "";
  for (const char of text.normalize("NFC")) {
    let safe = cache.get(char);
    if (safe === undefined) {
      const candidate = REPLACEMENTS[char] ?? char;
      try {
        font.encodeText(candidate);
        safe = candidate;
      } catch {
        safe = "?";
      }
      cache.set(char, safe);
    }
    out += safe;
  }
  return out;
}

class Writer {
  page!: PDFPage;
  y = 0;
  pageNo = 0;
  private cache = new Map<string, string>();
  constructor(
    readonly doc: PDFDocument,
    readonly font: PDFFont,
    readonly bold: PDFFont,
    readonly footer: string
  ) {
    this.newPage();
  }

  newPage() {
    this.page = this.doc.addPage([A4.width, A4.height]);
    this.pageNo += 1;
    this.y = A4.height - MARGIN;
    this.page.drawText(this.safe(`${this.footer} · page ${this.pageNo}`), { x: MARGIN, y: 28, size: 8, font: this.font, color: MUTED });
  }

  safe(text: string) {
    return pdfSafeText(this.font, text.replace(/\t/g, " "), this.cache);
  }

  ensure(height: number) {
    if (this.y - height < MARGIN) this.newPage();
  }

  lines(text: string, size: number, font: PDFFont, width: number): string[] {
    const out: string[] = [];
    for (const paragraph of this.safe(text).split("\n")) {
      let line = "";
      for (const word of paragraph.split(/\s+/)) {
        const next = line ? `${line} ${word}` : word;
        if (font.widthOfTextAtSize(next, size) <= width || !line) {
          // A single word wider than the column is cut.
          if (!line && font.widthOfTextAtSize(next, size) > width) {
            let cut = next;
            while (cut.length > 1 && font.widthOfTextAtSize(cut, size) > width) cut = cut.slice(0, -1);
            out.push(cut);
            line = next.slice(cut.length);
            continue;
          }
          line = next;
        } else {
          out.push(line);
          line = word;
        }
      }
      out.push(line);
    }
    return out;
  }

  text(text: string, options: { size?: number; bold?: boolean; color?: ReturnType<typeof rgb>; indent?: number; gap?: number } = {}) {
    const size = options.size ?? 9.5;
    const font = options.bold ? this.bold : this.font;
    const x = MARGIN + (options.indent ?? 0);
    const leading = size * 1.35;
    for (const line of this.lines(text, size, font, A4.width - MARGIN - x)) {
      this.ensure(leading);
      this.page.drawText(line, { x, y: this.y - size, size, font, color: options.color ?? INK });
      this.y -= leading;
    }
    this.y -= options.gap ?? 2;
  }

  heading(text: string) {
    this.ensure(40);
    this.y -= 10;
    this.text(text, { size: 13, bold: true, gap: 4 });
    this.page.drawLine({ start: { x: MARGIN, y: this.y }, end: { x: A4.width - MARGIN, y: this.y }, thickness: 0.6, color: RULE });
    this.y -= 8;
  }

  pairs(rows: [string, string][], labelWidth = 130) {
    for (const [label, value] of rows) {
      const valueLines = this.lines(value, 9.5, this.font, A4.width - 2 * MARGIN - labelWidth);
      const height = valueLines.length * 12.8;
      this.ensure(height);
      this.page.drawText(this.safe(label), { x: MARGIN, y: this.y - 9.5, size: 9.5, font: this.bold, color: INK });
      valueLines.forEach((line, i) => this.page.drawText(line, { x: MARGIN + labelWidth, y: this.y - 9.5 - i * 12.8, size: 9.5, font: this.font, color: INK }));
      this.y -= height + 3;
    }
  }
}

export async function buildDossierPdf(report: DossierReportData): Promise<{ buffer: Buffer; filename: string }> {
  const doc = await PDFDocument.create();
  doc.setTitle(`Gap report: ${report.dossier.name}, ${snapshotName(report.snapshot)}`);
  doc.setProducer("Andrei");
  doc.setCreator("Andrei dossier gap checker");
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const w = new Writer(doc, font, bold, `${report.dossier.name} · ${snapshotName(report.snapshot)} gap report`);
  const { snapshot } = report;

  w.text("Technical documentation gap report", { size: 18, bold: true, gap: 2 });
  w.text(report.dossier.name, { size: 12, color: MUTED, gap: 10 });
  w.pairs([
    ["Snapshot", `${snapshotName(snapshot)}, frozen ${snapshot.createdAt.slice(0, 16).replace("T", " ")} UTC${snapshot.createdByName ? ` by ${snapshot.createdByName}` : ""}, ${snapshot.fileCount} files`],
    ["Versions", `Rules ${snapshot.ruleSetVersion}; catalogue ${snapshot.catalogueVersion}; model ${snapshot.modelId ?? "none"}`],
    [
      "Findings",
      `${report.findings.length}: ${(["high", "medium", "low"] as const).map((s) => `${report.findings.filter((f) => f.severity === s).length} ${s}`).join(", ")}; ${report.findings.filter((f) => f.state === "open").length} not yet reviewed`,
    ],
    [
      "Attestation",
      report.attestations[0]
        ? `${report.attestations[0].signerName}, ${report.attestations[0].signedAt.slice(0, 16).replace("T", " ")} UTC. ${report.attestations[0].statement} Content hash ${report.attestations[0].contentHash.slice(0, 16)}...`
        : "Not attested.",
    ],
  ]);
  w.y -= 4;
  w.text(reportDisclaimer(report.scope), { size: 8, color: MUTED, gap: 6 });

  w.heading("Scope");
  w.pairs(scopeRows(report.scope));

  for (const view of report.readinessViews) {
  w.heading(report.readinessViews.length > 1 ? `Readiness by area: ${view.title}` : "Readiness by area");
  w.text("No single score: per area, the documents present or missing and the findings still open.", { size: 8.5, color: MUTED, gap: 6 });
  for (const area of view.areas.filter((a) => a.status !== "empty")) {
    const status = { gaps: "Gaps", to_review: "To review", ready: "No open gaps", empty: "" }[area.status];
    w.text(`${area.ref} · ${area.label}: ${status}`, { bold: true, gap: 0 });
    w.text(
      `${area.slots.present} present, ${area.slots.missing} missing${area.slots.notApplicable ? `, ${area.slots.notApplicable} not applicable` : ""}. Open findings: ${area.open.high} high, ${area.open.medium} medium, ${area.open.low} low.`,
      { indent: 10, color: MUTED, gap: 5 }
    );
  }
  }

  const diff = report.diff.diff;
  if (diff && report.diff.from) {
    w.heading(`Changes since ${snapshotName(report.diff.from)}`);
    w.text(`${diff.verified.length} verified, ${diff.stillOpen.length} still open, ${diff.added.length} new, ${diff.reopened.length} reopened.`, { gap: 6 });
    for (const v of diff.verified) {
      w.text(`Verified · ${v.finding.checkId} ${v.finding.title}${v.closedBy.length ? ` (closed by ${v.closedBy.map((c) => `${c.docNumber} rev ${c.toRevision ?? "?"}`).join(", ")})` : ""}`, { size: 8.5, indent: 6 });
    }
    for (const f of diff.reopened) w.text(`Reopened · ${f.checkId} ${f.title}`, { size: 8.5, indent: 6, color: SEVERITY_INK.high });
    for (const f of diff.added) w.text(`New · ${f.checkId} ${f.title}`, { size: 8.5, indent: 6 });
  }

  w.heading("Findings");
  let lastCheck = "";
  const multiMarket = activeMarkets(report.scope).length > 1;
  for (const f of report.findings) {
    if (f.checkId !== lastCheck) {
      w.ensure(60);
      w.y -= 4;
      w.text(`${f.checkId} · ${f.checkLabel}`, { size: 10.5, bold: true, gap: 4 });
      lastCheck = f.checkId;
    }
    w.ensure(50);
    w.text(`${SEVERITY_LABEL[f.severity]} · ${findingKindLabel(f.kind)}${multiMarket && f.markets.length === 1 ? ` · ${MARKET_LABEL[f.markets[0]!]} only` : ""} · ${STATE_LABEL[f.state]}${f.method === "llm" ? " · AI-assisted" : ""}${f.needsExpert ? " · needs expert review" : ""}${f.change === "new" ? " · new" : f.change === "reopened" ? " · reopened" : ""}`, {
      size: 8,
      color: SEVERITY_INK[f.severity],
      gap: 0,
    });
    w.text(f.title, { bold: true, gap: 1 });
    w.text(f.message, { size: 9, gap: 2 });
    if (f.referenceValue) w.text(`Reference value: ${f.referenceValue}`, { size: 9, gap: 2 });
    for (const c of f.citations) {
      const where = `${c.role === "deviation" ? "Differs" : "Compared with"} · ${c.docNumber ?? c.filename}${c.section ? ` §${c.section}` : ""}`;
      w.text(where, { size: 8, color: MUTED, indent: 10, gap: 0 });
      w.text(`"${c.excerpt ? c.quote.split("\n").join(" · ") : c.quote}"`, { size: 8.5, indent: 10, gap: 2 });
    }
    if (f.catalogueRefs.length) w.text(`Requirements: ${formatRequirementRefs(f.catalogueRefs)}`, { size: 8, color: MUTED, gap: 1 });
    if (f.state !== "open") w.text(`Review: ${[f.reviewerName, f.reviewNote].filter(Boolean).join(": ")}`, { size: 8, color: MUTED, gap: 1 });
    w.y -= 6;
  }

  if (report.gspr) {
    const flagged = report.gspr.rows.filter((r) => r.findings.length > 0);
    w.heading(`GSPR checklist (${report.gspr.docNumber ?? "GSPR"}): rows with open findings`);
    w.text(`${report.gspr.rows.length} rows read; ${flagged.length} with findings. The full checklist is in the workbook export.`, { size: 8.5, color: MUTED, gap: 6 });
    for (const row of flagged) {
      w.text(`${row.label} · applies: ${row.applies} · evidence: ${row.evidence || "—"}`, { size: 9, bold: true, gap: 0 });
      for (const title of row.findings) w.text(title, { size: 8.5, indent: 10, gap: 1 });
      w.y -= 3;
    }
  }

  const bytes = await doc.save();
  return { buffer: Buffer.from(bytes), filename: `${reportFileStem(report)}.pdf` };
}
