import { docBySlot, docsInSlots, finding } from "@/lib/dossier/engine/checks/helpers";
import {
  formatTemperatureRange,
  parseTemperatureRange,
  sameTemperatureRange,
  type TemperatureRange,
} from "@/lib/dossier/engine/normalize";
import { citeLine, docLabel, documentLines } from "@/lib/dossier/engine/text";
import type { CheckContext, CheckDocument, CheckRunResult, Citation, FindingDraft } from "@/lib/dossier/engine/types";

// ── C-07: intended user, self-test and near-patient status ─────────────

const SETTINGS = [
  { flag: "near_patient", label: "near-patient testing", pattern: /\b(near[- ]patient|point[- ]of[- ]care|POCT?)\b/i },
  { flag: "self_test", label: "self-testing", pattern: /\b(self[- ]test(?:ing|s)?|home use|lay (?:users?|persons?))\b/i },
] as const;

const NEGATION = /\b(not|no|never|neither|nor|excluded?|exclusion|N\/A|unsuitable|only for|professional (?:laboratory )?use only)\b/i;

/** Sentences that claim a self-test / near-patient use (no negation before the term). */
function positiveClaims(line: string, pattern: RegExp): string[] {
  return line
    .split(/(?<=[.;!?])\s+|\s+\|\s+/)
    .filter((sentence) => {
      const match = pattern.exec(sentence);
      if (!match) return false;
      return !NEGATION.test(sentence.slice(0, match.index));
    })
    .map((sentence) => sentence.trim());
}

export function checkIntendedUser(ctx: CheckContext): CheckRunResult {
  const findings: FindingDraft[] = [];
  for (const setting of SETTINGS) {
    if (ctx.scope.flags.includes(setting.flag)) continue;
    const references: Citation[] = [];
    for (const doc of docsInSlots(ctx, ["device_description", "intended_purpose", "ifu"])) {
      const { lines } = documentLines(doc);
      const index = lines.findIndex((line) => setting.pattern.test(line) && NEGATION.test(line));
      if (index >= 0) references.push(citeLine(doc, index, "reference"));
    }
    for (const doc of ctx.documents) {
      const claims: { line: number; sentence: string }[] = [];
      documentLines(doc).lines.forEach((line, index) => {
        for (const sentence of positiveClaims(line, setting.pattern)) claims.push({ line: index, sentence });
      });
      if (claims.length === 0) continue;
      findings.push(
        finding({
          checkId: "C-07",
          severity: "high",
          kind: "inconsistent",
          fieldType: "intended_user",
          subjectKey: `${setting.flag}:${doc.docNumber ?? doc.filename}`,
          title: `${doc.docNumber ?? doc.filename} claims ${setting.label}; the device is not for ${setting.label}`,
          message: `${docLabel(doc)} says "${claims[0]!.sentence}". The scope does not include ${setting.label}${references.length ? `, and ${references.map((r) => r.docNumber ?? r.filename).join(", ")} exclude it` : ""}. A ${setting.label} claim also brings GSPR 9.4 / 19 / 20.4.2 and notified-body requirements the dossier does not address.`,
          referenceValue: `Not for ${setting.label}`,
          citations: [
            ...claims.map((c) => citeLine(doc, c.line, "deviation", { quote: c.sentence })),
            ...references.filter((r) => r.versionId !== doc.versionId),
          ],
          catalogueRefs: ["T-1.1(c)(viii)", "G-20.2(q)", "G-20.4.1(e)"],
        })
      );
    }
  }
  return { checkId: "C-07", findings, skipped: null };
}

// ── LBL: label vs IFU storage ──────────────────────────────────────────

type StorageStatement = { doc: CheckDocument; line: number; range: TemperatureRange; quote: string };

/** Kit storage statements only: label temperature fields, IFU "Store at …", device-description "Storage" row. Not specimen storage or transport. */
function storageStatements(doc: CheckDocument): StorageStatement[] {
  const view = documentLines(doc);
  const out: StorageStatement[] = [];
  view.lines.forEach((line, index) => {
    const section = view.sectionAt(index)?.title ?? "";
    if (/specimen|transport|sample/i.test(section)) return;
    let text: string | null = null;
    if (/^\[?(temperature limit|storage temperature|store at)\]?$/i.test(line)) text = view.lines[index + 1] ?? null;
    else if (/\[temp(?:erature)?(?: limit)?\]/i.test(line)) text = line.split(/\[temp(?:erature)?(?: limit)?\]/i)[1] ?? null;
    else if (/^storage$/i.test(line)) text = view.lines[index + 1] ?? null;
    else if (/\bstore (?:at|between|below)\b/i.test(line) && !/specimen|sample/i.test(line)) text = line;
    if (!text) return;
    const range = parseTemperatureRange(text);
    if (!range) return;
    const lineIndex = text === line ? index : /^\[?(temperature limit|storage temperature|store at|storage)\]?$/i.test(line) ? index + 1 : index;
    out.push({ doc, line: lineIndex, range, quote: view.lines[lineIndex]! });
  });
  return out;
}

export function checkLabelStorage(ctx: CheckContext): CheckRunResult {
  const ifu = docBySlot(ctx, "ifu");
  const labels = docsInSlots(ctx, ["labels"]);
  if (!ifu || labels.length === 0) return { checkId: "LBL", findings: [], skipped: "Needs both labels and an IFU." };
  const reference = storageStatements(ifu)[0];
  if (!reference) return { checkId: "LBL", findings: [], skipped: "The IFU states no storage temperature." };
  const description = docBySlot(ctx, "device_description");
  const descriptionStatement = description ? storageStatements(description)[0] : undefined;
  const findings: FindingDraft[] = [];
  for (const label of labels) {
    const wrong = storageStatements(label).filter((s) => !sameTemperatureRange(s.range, reference.range));
    if (wrong.length === 0) continue;
    findings.push(
      finding({
        checkId: "LBL",
        severity: "high",
        kind: "inconsistent",
        fieldType: "storage_temperature",
        subjectKey: label.docNumber ?? label.filename,
        title: `${label.docNumber ?? label.filename} shows storage ${formatTemperatureRange(wrong[0]!.range)}; the IFU says ${formatTemperatureRange(reference.range)}`,
        message: `${docLabel(label)} gives the storage temperature as "${wrong[0]!.quote}"${wrong.length > 1 ? ` (${wrong.length} places)` : ""}. ${docLabel(ifu)}${descriptionStatement && sameTemperatureRange(descriptionStatement.range, reference.range) ? ` and ${descriptionStatement.doc.docNumber}` : ""} say ${formatTemperatureRange(reference.range)}. Users store the kit by the label.`,
        referenceValue: formatTemperatureRange(reference.range),
        citations: [
          ...wrong.map((s) => citeLine(s.doc, s.line, "deviation", { value: formatTemperatureRange(s.range) })),
          citeLine(ifu, reference.line, "reference", { value: formatTemperatureRange(reference.range) }),
          ...(descriptionStatement ? [citeLine(descriptionStatement.doc, descriptionStatement.line, "reference", { value: formatTemperatureRange(descriptionStatement.range) })] : []),
        ],
        catalogueRefs: ["G-20.2(k)", "G-20.4.1(k)"],
      })
    );
  }
  return { checkId: "LBL", findings, skipped: null };
}
