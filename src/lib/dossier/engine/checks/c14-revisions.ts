import {
  docBySlot,
  docNumberPrefixes,
  documentReferences,
  finding,
  registerDoc,
} from "@/lib/dossier/engine/checks/helpers";
import { parseGsprRows } from "@/lib/dossier/engine/extract/gspr";
import { citeLine, docLabel, documentLines, findLine } from "@/lib/dossier/engine/text";
import type { CheckContext, CheckDocument, CheckRunResult, FindingDraft } from "@/lib/dossier/engine/types";

/**
 * C-14: cited revisions are current.
 *
 * - Every "ND-XX-123 rev Y" citation must match the current revision in
 *   the index register (or, without an index, the uploaded current file).
 * - Each file's own revision must match the index entry for it.
 * - The IFU must carry its date of issue and revision history
 *   (Annex I 20.4.1(ae)).
 */

const sameRevision = (a: string | null, b: string | null) =>
  (a ?? "").replace(/^0+(?=\d)/, "").toUpperCase() === (b ?? "").replace(/^0+(?=\d)/, "").toUpperCase();

export function checkRevisions(ctx: CheckContext): CheckRunResult {
  const findings: FindingDraft[] = [];
  const index = registerDoc(ctx);
  const register = new Map(ctx.register?.entries.map((entry) => [entry.docNumber, entry]) ?? []);
  const prefixes = docNumberPrefixes(ctx);

  const currentRevision = (docNumber: string): { revision: string | null; source: "index" | "file" } | null => {
    const entry = register.get(docNumber);
    if (entry?.revision) return { revision: entry.revision, source: "index" };
    const doc = ctx.documents.find((d) => d.docNumber === docNumber);
    return doc?.revision ? { revision: doc.revision, source: "file" } : null;
  };
  const indexLine = (docNumber: string) => (index ? findLine(index, docNumber) : -1);

  // 1. Citations of other documents' revisions.
  for (const doc of ctx.documents) {
    if (index && doc.versionId === index.versionId) continue;
    const view = documentLines(doc);
    const grouped = new Map<string, { cited: string; revision: string; lines: number[]; texts: string[] }>();
    view.lines.forEach((line, lineIndex) => {
      for (const ref of documentReferences(line, prefixes)) {
        if (!ref.revision || ref.docNumber === doc.docNumber) continue;
        const current = currentRevision(ref.docNumber);
        if (!current?.revision || sameRevision(current.revision, ref.revision)) continue;
        const key = `${ref.docNumber}|${ref.revision}`;
        const entry = grouped.get(key) ?? { cited: ref.docNumber, revision: ref.revision, lines: [], texts: [] };
        entry.lines.push(lineIndex);
        entry.texts.push(`${ref.docNumber} rev ${ref.revision}`);
        grouped.set(key, entry);
      }
    });
    for (const entry of grouped.values()) {
      const current = currentRevision(entry.cited)!;
      const gsprRows = doc.slots.includes("gspr_checklist") ? parseGsprRows(doc) : [];
      const rows = [
        ...new Set(
          entry.lines
            .map((line) => [...gsprRows].reverse().find((row) => row.line <= line)?.key)
            .filter((key): key is string => Boolean(key))
        ),
      ];
      const where = rows.length ? ` (GSPR rows ${rows.join(", ")})` : "";
      const citedDoc = ctx.documents.find((d) => d.docNumber === entry.cited);
      const refLine = indexLine(entry.cited);
      findings.push(
        finding({
          checkId: "C-14",
          severity: "medium",
          kind: "outdated_reference",
          fieldType: "cited_revision",
          subjectKey: `${doc.docNumber ?? doc.filename}->${entry.cited}`,
          title: `${doc.docNumber ?? doc.filename} cites ${entry.cited} rev ${entry.revision}; current is rev ${current.revision}`,
          message: `${docLabel(doc)} cites "${entry.cited} rev ${entry.revision}"${where}. ${current.source === "index" && index ? `The index ${docLabel(index)} lists` : "The uploaded file is"} rev ${current.revision} as current.`,
          referenceValue: `${entry.cited} rev ${current.revision}`,
          citations: [
            ...entry.lines.map((line) => citeLine(doc, line, "deviation")),
            ...(index && refLine >= 0 ? [citeLine(index, refLine, "reference", { value: `rev ${current.revision}` })] : []),
            ...(citedDoc ? [citeLine(citedDoc, 0, "context", { quote: citedDoc.text.headers.split("\n").pop() || citedDoc.filename })] : []),
          ],
          catalogueRefs: ["T-4(d)", "T-0"],
        })
      );
    }
  }

  // 2. A file's own revision vs the index.
  if (index) {
    for (const doc of ctx.documents) {
      if (!doc.docNumber || doc.versionId === index.versionId) continue;
      const entry = register.get(doc.docNumber);
      if (!entry?.revision || !doc.revision || sameRevision(entry.revision, doc.revision)) continue;
      const header = doc.text.headers.split("\n").find((line) => line.includes(doc.docNumber!)) ?? null;
      findings.push(
        finding({
          checkId: "C-14",
          severity: "high",
          kind: "outdated_reference",
          fieldType: "file_revision",
          subjectKey: doc.docNumber,
          title: `${doc.docNumber}: the uploaded file is rev ${doc.revision}; the index lists rev ${entry.revision}`,
          message: `The uploaded ${docLabel(doc)} is rev ${doc.revision}${doc.issueDate ? ` (${doc.issueDate})` : ""}. The index ${docLabel(index)} lists rev ${entry.revision}${entry.issueDate ? ` dated ${entry.issueDate}` : ""} as current. Upload the indexed revision or correct the index.`,
          referenceValue: `rev ${entry.revision}`,
          citations: [
            header
              ? { versionId: doc.versionId, docNumber: doc.docNumber, filename: doc.filename, section: "Page header", quote: header, value: `rev ${doc.revision}`, role: "deviation" as const }
              : citeLine(doc, 0, "deviation", { value: `rev ${doc.revision}` }),
            citeLine(index, Math.max(0, indexLine(doc.docNumber)), "reference", { value: `rev ${entry.revision}` }),
          ],
          catalogueRefs: ["T-0"],
        })
      );
    }
  }

  // 3. IFU date of issue and revision history (Annex I 20.4.1(ae)).
  const ifu = docBySlot(ctx, "ifu");
  if (ifu) findings.push(...ifuRevisionInfo(ifu, ctx.scope.product === "md" ? "Annex I 23.4(y)" : "Annex I 20.4.1(ae)"));

  return { checkId: "C-14", findings, skipped: null };
}

function ifuRevisionInfo(ifu: CheckDocument, provision: string): FindingDraft[] {
  const view = documentLines(ifu);
  const hasHistory = view.lines.some((line) => /\b(revision|change|version) history\b|\bdescription of (the )?changes\b|\bsummary of changes\b/i.test(line));
  const hasDate = Boolean(ifu.issueDate) || view.lines.some((line) => /\bdate of (issue|revision)\b/i.test(line));
  if (hasHistory && hasDate) return [];
  const missing = [!hasDate && "a date of issue", !hasHistory && "a revision history (identifier and description of the changes)"].filter(Boolean);
  return [
    finding({
      checkId: "C-14",
      severity: "medium",
      kind: "incomplete",
      fieldType: "ifu_revision_info",
      subjectKey: ifu.docNumber ?? ifu.filename,
      title: `The IFU has no ${!hasDate ? "date of issue" : ""}${!hasDate && !hasHistory ? " and no " : ""}${!hasHistory ? "revision history" : ""}`,
      message: `${docLabel(ifu)} lacks ${missing.join(" and ")}. ${provision} requires the IFU's date of issue or latest revision, its identifier and an indication of the changes.`,
      referenceValue: null,
      citations: [citeLine(ifu, 0, "deviation", { quote: ifu.text.headers.split("\n").pop() || view.lines[0] || ifu.filename })],
      catalogueRefs: ["G-20.4.1(ae)"],
      // 21 CFR 809.10(b)(15) asks for the date of issuance only; the indication of changes is an IVDR element.
      ...(hasDate ? { markets: ["eu" as const] } : {}),
    }),
  ];
}
