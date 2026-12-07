import PizZip from "pizzip";
import type { AnswerKey, AnswerKeyIssue, AnswerKeyNearMiss } from "@/lib/dossier/eval/answer-key-types";
import type { SlotLabels } from "@/lib/dossier/eval/score-onboarding";
import type { DossierScope } from "@/lib/dossier/scope";

/**
 * Mock dossiers as specs (plan 2, P6). A spec holds the documents (doc
 * control, sections, tables), the planted issues, a held-out set scored
 * separately, and near-miss controls. DOCX files, the answer key and the
 * slot labels are all rendered from it, so documents and key cannot drift.
 *
 * Circularity: when the same author writes the planted issues and the
 * checks, the planted set measures whether the checks do what was meant,
 * not whether they catch what a notified body or the FDA would. The
 * held-out set is written before the checks and never tuned against.
 */

export type MockBlock =
  | { heading: string; level?: 1 | 2 | 3 }
  | { p: string }
  | { table: string[][] };

export type MockDocument = {
  /** Path under the dossier folder, e.g. "v1/03_TX-LB-201_Instructions_for_use.docx". */
  file: string;
  docNumber: string;
  title: string;
  revision: string;
  issueDate: string | null;
  /** Gold slots (onboarding labels). */
  slots: string[];
  /** Word page-header line, when the doc control lives there. */
  header?: string;
  /** Omit the doc-control table (doc control in the header or a body line only). */
  noControlTable?: boolean;
  blocks: MockBlock[];
};

export type MockIssue = {
  id: string;
  checkId: string;
  severity: AnswerKeyIssue["severity"];
  docNumbers: string[];
  /** Documents every hit must cite; defaults to none beyond the overlap rule. */
  requiredDocNumbers?: string[];
  /** Quoted wrong values; a hit must mention one. */
  wrongValues: string[];
  wrong: string;
  expectedFinding: string;
  correctValue: string;
  difficulty: AnswerKeyIssue["difficulty"];
  catalogueRefs?: string[];
};

export type MockSpec = {
  name: string;
  description: string;
  /** The scope a reviewer would confirm (truth values for the checks). */
  scope: DossierScope;
  documents: MockDocument[];
  issues: MockIssue[];
  /** Written before the checks; reported separately, never tuned against. */
  heldOut: MockIssue[];
  nearMisses: AnswerKeyNearMiss[];
  expectedMissingSlots: string[];
};

// ── DOCX ───────────────────────────────────────────────────────────────

const W_NS = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';

const xml = (text: string) =>
  text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

const run = (text: string, bold = false) =>
  `<w:r>${bold ? "<w:rPr><w:b/></w:rPr>" : ""}<w:t xml:space="preserve">${xml(text)}</w:t></w:r>`;

const para = (text: string, style?: string, bold = false) =>
  `<w:p>${style ? `<w:pPr><w:pStyle w:val="${style}"/></w:pPr>` : ""}${run(text, bold)}</w:p>`;

function table(rows: string[][]): string {
  const cols = Math.max(...rows.map((r) => r.length));
  const width = Math.floor(9000 / cols);
  const grid = Array.from({ length: cols }, () => `<w:gridCol w:w="${width}"/>`).join("");
  const body = rows
    .map(
      (row, r) =>
        `<w:tr>${Array.from({ length: cols }, (_, c) => `<w:tc><w:tcPr><w:tcW w:type="dxa" w:w="${width}"/></w:tcPr>${para(row[c] ?? "", undefined, r === 0)}</w:tc>`).join("")}</w:tr>`
    )
    .join("");
  return `<w:tbl><w:tblPr><w:tblStyle w:val="TableGrid"/><w:tblW w:type="auto" w:w="0"/></w:tblPr><w:tblGrid>${grid}</w:tblGrid>${body}</w:tbl>`;
}

function documentXml(doc: MockDocument): string {
  const parts = [para(doc.title, "Title")];
  if (!doc.noControlTable) {
    parts.push(
      table([
        ["Field", "Value"],
        ["Document ID", doc.docNumber],
        ["Revision", doc.revision],
        ["Date of issue", doc.issueDate ?? "—"],
      ])
    );
  }
  for (const block of doc.blocks) {
    if ("heading" in block) parts.push(para(block.heading, `Heading${block.level ?? 1}`));
    else if ("p" in block) parts.push(para(block.p));
    else parts.push(table(block.table), para(""));
  }
  const sect = doc.header
    ? '<w:sectPr><w:headerReference w:type="default" r:id="rIdHeader1"/></w:sectPr>'
    : "<w:sectPr/>";
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document ${W_NS}><w:body>${parts.join("")}${sect}</w:body></w:document>`;
}

const STYLES = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:styles ${W_NS}>${[
  ["Title", "Title", 36],
  ["Heading1", "heading 1", 28],
  ["Heading2", "heading 2", 24],
  ["Heading3", "heading 3", 22],
]
  .map(([id, name, size]) => `<w:style w:type="paragraph" w:styleId="${id}"><w:name w:val="${name}"/><w:rPr><w:b/><w:sz w:val="${size}"/></w:rPr></w:style>`)
  .join("")}</w:styles>`;

/** Fixed zip timestamp: generating the same spec twice gives the same bytes. */
const ZIP_DATE = new Date(2026, 0, 1, 0, 0, 0);

export function renderMockDocx(doc: MockDocument): Buffer {
  const zip = new PizZip();
  const add = (name: string, content: string) => zip.file(name, content, { date: ZIP_DATE, createFolders: false });
  add(
    "[Content_Types].xml",
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>${doc.header ? '<Override PartName="/word/header1.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.header+xml"/>' : ""}</Types>`
  );
  add(
    "_rels/.rels",
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>'
  );
  add(
    "word/_rels/document.xml.rels",
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rIdStyles" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>${doc.header ? '<Relationship Id="rIdHeader1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/header" Target="header1.xml"/>' : ""}</Relationships>`
  );
  add("word/document.xml", documentXml(doc));
  add("word/styles.xml", STYLES);
  if (doc.header) add("word/header1.xml", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:hdr ${W_NS}>${para(doc.header)}</w:hdr>`);
  return zip.generate({ type: "nodebuffer", compression: "DEFLATE" }) as Buffer;
}

// ── Answer key and slot labels ─────────────────────────────────────────

function keyIssue(issue: MockIssue): AnswerKeyIssue {
  return {
    id: issue.id,
    checkId: issue.checkId,
    catalogueRefs: issue.catalogueRefs ?? [],
    severity: issue.severity,
    locations: issue.docNumbers.join("; "),
    docNumbers: issue.docNumbers,
    wrong: issue.wrong,
    wrongValues: issue.wrongValues,
    requiredDocNumbers: issue.requiredDocNumbers ?? [],
    expectedFinding: issue.expectedFinding,
    correctValue: issue.correctValue,
    difficulty: issue.difficulty,
    closedInV2: false,
    closedNote: "",
  };
}

/** The answer key of the planted issues; `heldOut` is scored with the same key shape, separately. */
export function answerKeyFromSpec(spec: MockSpec): { key: AnswerKey; heldOut: AnswerKeyIssue[] } {
  return {
    key: {
      source: `Generated from spec "${spec.name}" (scripts/dossier/generate-mock.ts)`,
      documents: spec.documents.map((d) => ({ docNumber: d.docNumber, title: d.title, v1File: d.file, v1Revision: d.revision, v2File: null, v2Revision: null })),
      abbreviations: {},
      issues: spec.issues.map(keyIssue),
      nearMisses: spec.nearMisses,
      v2Expected: [],
      truthValues: {},
    },
    heldOut: spec.heldOut.map(keyIssue),
  };
}

export function slotLabelsFromSpec(spec: MockSpec): SlotLabels {
  return {
    description: spec.description,
    scope: { deviceClass: spec.scope.deviceClass ?? "", flags: spec.scope.flags },
    files: spec.documents.map((d) => ({
      file: d.file,
      docNumber: d.docNumber,
      title: d.title,
      revision: d.revision,
      issueDate: d.issueDate,
      slots: d.slots,
      currentWithV2: true,
    })),
    expectedMissingSlotsV1: spec.expectedMissingSlots,
    expectedQueueConflicts: [],
  };
}
