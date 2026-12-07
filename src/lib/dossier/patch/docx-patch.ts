import PizZip from "pizzip";
import { minimalChange, type Hunk } from "@/lib/dossier/patch/word-diff";

export { minimalChange };

/**
 * Tracked-change patches on a customer's own DOCX (P9). Only the targeted
 * paragraphs are rewritten; every other byte of document.xml is kept. Each
 * change is a real Word revision (w:del / w:ins, or a deleted table row)
 * by a named author, with a comment that marks it as drafted by Andrei
 * (EU AI Act Art. 50(2) marking of AI-generated text).
 */

export type DocxParagraph = {
  /** Position among all <w:p> elements of word/document.xml. */
  index: number;
  text: string;
  inTable: boolean;
};

export type PatchEdit =
  | { kind: "replace"; paragraph: number; find: string; replace: string }
  | { kind: "delete_row"; paragraph: number };

export type PatchOptions = {
  author: string;
  /** ISO timestamp for the revisions (fixed in tests). */
  date: string;
  /** Comment attached to every change. */
  comment: string;
};

type ParagraphSpan = { start: number; end: number; xml: string };

const PARAGRAPH = /<w:p(?:\s[^>]*)?>[\s\S]*?<\/w:p>|<w:p(?:\s[^>]*)?\/>/g;
const RUN = /<w:r(?:\s[^>]*)?>[\s\S]*?<\/w:r>/g;

const decode = (text: string) =>
  text.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, "&");
const encode = (text: string) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

function paragraphSpans(xml: string): ParagraphSpan[] {
  return [...xml.matchAll(PARAGRAPH)].map((m) => ({ start: m.index!, end: m.index! + m[0].length, xml: m[0] }));
}

/** Text of a run: w:t and tabs, nothing from deleted text. */
function runText(run: string): string {
  let text = "";
  for (const m of run.matchAll(/<w:t(?:\s[^>]*)?>([\s\S]*?)<\/w:t>|<w:t(?:\s[^>]*)?\/>|<w:tab\/>/g)) {
    if (m[0].startsWith("<w:tab")) text += "\t";
    else text += decode(m[1] ?? "");
  }
  return text;
}

/** Paragraph text as Word shows it (existing deletions excluded). */
function paragraphText(paragraph: string): string {
  const withoutDeleted = paragraph.replace(/<w:del\s[\s\S]*?<\/w:del>/g, "");
  return [...withoutDeleted.matchAll(RUN)].map((m) => runText(m[0])).join("");
}

function inTable(xml: string, offset: number): boolean {
  const before = xml.slice(0, offset);
  return before.lastIndexOf("<w:tc>") > before.lastIndexOf("</w:tc>") || before.lastIndexOf("<w:tc ") > before.lastIndexOf("</w:tc>");
}

export function readDocumentXml(buffer: Buffer): string {
  const file = new PizZip(buffer).file("word/document.xml");
  if (!file) throw new Error("Not a Word document (word/document.xml is missing)");
  return file.asText();
}

export function listDocxParagraphs(buffer: Buffer): DocxParagraph[] {
  const xml = readDocumentXml(buffer);
  return paragraphSpans(xml).map((span, index) => ({ index, text: paragraphText(span.xml), inTable: inTable(xml, span.start) }));
}

class Ids {
  constructor(private next: number) {}
  take() {
    this.next += 1;
    return this.next;
  }
}

function runProps(run: string): string {
  return /<w:rPr>[\s\S]*?<\/w:rPr>/.exec(run)?.[0] ?? "";
}

function textRun(props: string, text: string, deleted = false): string {
  const tag = deleted ? "w:delText" : "w:t";
  // Tabs stay tabs.
  const parts = text.split("\t").map((part) => (part ? `<${tag} xml:space="preserve">${encode(part)}</${tag}>` : ""));
  return `<w:r>${props}${parts.join("<w:tab/>")}</w:r>`;
}

function commentMarks(id: number): { start: string; end: string } {
  return {
    start: `<w:commentRangeStart w:id="${id}"/>`,
    end: `<w:commentRangeEnd w:id="${id}"/><w:r><w:rPr><w:rStyle w:val="CommentReference"/></w:rPr><w:commentReference w:id="${id}"/></w:r>`,
  };
}

/** Rewrites one paragraph with a tracked replacement of text[start, end). */
function replaceInParagraph(paragraph: string, start: number, end: number, insert: string, revision: (kind: "ins" | "del") => string, comment: { start: string; end: string }): string {
  const openEnd = paragraph.indexOf(">") + 1;
  const open = paragraph.slice(0, openEnd);
  const closeStart = paragraph.lastIndexOf("</w:p>");
  const inner = paragraph.slice(openEnd, closeStart);
  let out = "";
  let cursor = 0;
  let offset = 0;
  let inserted = false;
  const tokens = [...inner.matchAll(/<w:del\s[\s\S]*?<\/w:del>|<w:r(?:\s[^>]*)?>[\s\S]*?<\/w:r>/g)];
  for (const token of tokens) {
    out += inner.slice(cursor, token.index!);
    cursor = token.index! + token[0].length;
    const xml = token[0];
    if (xml.startsWith("<w:del")) {
      out += xml;
      continue;
    }
    const text = runText(xml);
    const runStart = offset;
    const runEnd = offset + text.length;
    offset = runEnd;
    if (runEnd <= start || runStart >= end) {
      if (!inserted && runStart >= end && start === end) {
        out += `${comment.start}<w:ins ${revision("ins")}>${textRun(runProps(xml), insert)}</w:ins>${comment.end}`;
        inserted = true;
      }
      out += xml;
      continue;
    }
    const props = runProps(xml);
    const before = text.slice(0, Math.max(0, start - runStart));
    const middle = text.slice(Math.max(0, start - runStart), Math.min(text.length, end - runStart));
    const after = text.slice(Math.min(text.length, end - runStart));
    if (before) out += textRun(props, before);
    if (runStart <= start) out += comment.start;
    if (middle) out += `<w:del ${revision("del")}>${textRun(props, middle, true)}</w:del>`;
    if (runEnd >= end && !inserted) {
      if (insert) out += `<w:ins ${revision("ins")}>${textRun(props, insert)}</w:ins>`;
      out += comment.end;
      inserted = true;
    }
    if (after) out += textRun(props, after);
  }
  out += inner.slice(cursor);
  if (!inserted && insert) out += `${comment.start}<w:ins ${revision("ins")}>${textRun("", insert)}</w:ins>${comment.end}`;
  return `${open}${out}</w:p>`;
}

/** Marks the table row holding the paragraph as deleted (row and its text). */
function deleteRow(xml: string, paragraphStart: number, revision: (kind: "ins" | "del") => string, comment: { start: string; end: string }): { xml: string; ok: boolean } {
  const rowStart = Math.max(xml.lastIndexOf("<w:tr>", paragraphStart), xml.lastIndexOf("<w:tr ", paragraphStart));
  const rowEnd = xml.indexOf("</w:tr>", paragraphStart);
  if (rowStart < 0 || rowEnd < 0) return { xml, ok: false };
  let row = xml.slice(rowStart, rowEnd + "</w:tr>".length);
  const openEnd = row.indexOf(">") + 1;
  if (/<w:trPr>/.test(row)) row = row.replace(/<w:trPr>/, `<w:trPr><w:del ${revision("del")}/>`);
  else row = `${row.slice(0, openEnd)}<w:trPr><w:del ${revision("del")}/></w:trPr>${row.slice(openEnd)}`;
  let first = true;
  row = row.replace(/<w:r(?:\s[^>]*)?>[\s\S]*?<\/w:r>/g, (run) => {
    const deleted = run.replace(/<w:t(\s[^>]*)?>/g, "<w:delText$1>").replace(/<\/w:t>/g, "</w:delText>");
    const wrapped = `<w:del ${revision("del")}>${deleted}</w:del>`;
    if (first) {
      first = false;
      return `${comment.start}${wrapped}${comment.end}`;
    }
    return wrapped;
  });
  return { xml: xml.slice(0, rowStart) + row + xml.slice(rowEnd + "</w:tr>".length), ok: true };
}

function addComments(zip: PizZip, comments: { id: number; text: string; author: string }[], date: string) {
  if (comments.length === 0) return;
  const body = comments
    .map(
      (c) =>
        `<w:comment w:id="${c.id}" w:author="${encode(c.author)}" w:date="${date}" w:initials="AI"><w:p><w:r><w:t xml:space="preserve">${encode(c.text)}</w:t></w:r></w:p></w:comment>`
    )
    .join("");
  const existing = zip.file("word/comments.xml")?.asText();
  if (existing) {
    zip.file("word/comments.xml", existing.replace("</w:comments>", `${body}</w:comments>`));
    return;
  }
  zip.file(
    "word/comments.xml",
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<w:comments xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">${body}</w:comments>`
  );
  const relsPath = "word/_rels/document.xml.rels";
  const rels = zip.file(relsPath)!.asText();
  zip.file(
    relsPath,
    rels.replace(
      "</Relationships>",
      `<Relationship Id="rIdAndreiComments" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/comments" Target="comments.xml"/></Relationships>`
    )
  );
  const types = zip.file("[Content_Types].xml")!.asText();
  if (!types.includes("/word/comments.xml")) {
    zip.file(
      "[Content_Types].xml",
      types.replace(
        "</Types>",
        `<Override PartName="/word/comments.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.comments+xml"/></Types>`
      )
    );
  }
}

export type PatchResult = { buffer: Buffer; applied: number; skipped: { edit: PatchEdit; reason: string }[] };

/**
 * Applies edits as tracked changes. An edit whose text is not found exactly
 * once in its paragraph is skipped (never guessed). Edits apply from the
 * end of the document backwards so paragraph offsets stay valid.
 */
export function applyDocxPatch(buffer: Buffer, edits: PatchEdit[], options: PatchOptions): PatchResult {
  const zip = new PizZip(buffer);
  let xml = readDocumentXml(buffer);
  const existingIds = [...xml.matchAll(/w:id="(\d+)"/g)].map((m) => Number(m[1]));
  const ids = new Ids(Math.max(1000, ...existingIds) + 1);
  const revision = (kind: "ins" | "del") => {
    void kind;
    return `w:id="${ids.take()}" w:author="${encode(options.author)}" w:date="${options.date}"`;
  };
  const comments: { id: number; text: string; author: string }[] = [];
  const skipped: PatchResult["skipped"] = [];
  let applied = 0;

  const ordered = [...edits].sort((a, b) => b.paragraph - a.paragraph);
  for (const edit of ordered) {
    const spans = paragraphSpans(xml);
    const span = spans[edit.paragraph];
    if (!span) {
      skipped.push({ edit, reason: "paragraph not found" });
      continue;
    }
    const commentId = ids.take();
    const marks = commentMarks(commentId);
    if (edit.kind === "delete_row") {
      if (!inTable(xml, span.start)) {
        skipped.push({ edit, reason: "paragraph is not in a table" });
        continue;
      }
      const result = deleteRow(xml, span.start, revision, marks);
      if (!result.ok) {
        skipped.push({ edit, reason: "table row not found" });
        continue;
      }
      xml = result.xml;
    } else {
      const text = paragraphText(span.xml);
      const first = text.indexOf(edit.find);
      if (!edit.find || first < 0 || text.indexOf(edit.find, first + 1) >= 0) {
        skipped.push({ edit, reason: first < 0 ? "text not found in the paragraph" : "text is not unique in the paragraph" });
        continue;
      }
      const change = minimalChange(edit.find, edit.replace);
      const start = first + change.prefix;
      const end = start + change.del.length;
      xml = xml.slice(0, span.start) + replaceInParagraph(span.xml, start, end, change.ins, revision, marks) + xml.slice(span.end);
    }
    comments.push({ id: commentId, text: options.comment, author: options.author });
    applied += 1;
  }
  zip.file("word/document.xml", xml);
  addComments(zip, comments, options.date);
  return { buffer: zip.generate({ type: "nodebuffer", compression: "DEFLATE" }), applied, skipped };
}

/** A whole-paragraph result of several fixes: tracked hunks against the original text, or the row deleted. */
export type ParagraphRewrite = ({ paragraph: number; hunks: Hunk[] } | { paragraph: number; deleteRow: true }) & {
  author: string;
  comment: string;
};

/**
 * Applies combined fixes, one comment per changed paragraph. Hunk offsets
 * are in the paragraph's original text (as listDocxParagraphs reads it);
 * they apply right to left, so each lands on runs not yet touched.
 */
export function applyParagraphRewrites(buffer: Buffer, rewrites: ParagraphRewrite[], date: string): PatchResult {
  const zip = new PizZip(buffer);
  let xml = readDocumentXml(buffer);
  const existingIds = [...xml.matchAll(/w:id="(\d+)"/g)].map((m) => Number(m[1]));
  const ids = new Ids(Math.max(1000, ...existingIds) + 1);
  const comments: { id: number; text: string; author: string }[] = [];
  const skipped: PatchResult["skipped"] = [];
  let applied = 0;

  for (const rewrite of [...rewrites].sort((a, b) => b.paragraph - a.paragraph)) {
    const revision = () => `w:id="${ids.take()}" w:author="${encode(rewrite.author)}" w:date="${date}"`;
    const span = paragraphSpans(xml)[rewrite.paragraph];
    const asEdit: PatchEdit = "deleteRow" in rewrite ? { kind: "delete_row", paragraph: rewrite.paragraph } : { kind: "replace", paragraph: rewrite.paragraph, find: "", replace: "" };
    if (!span) {
      skipped.push({ edit: asEdit, reason: "paragraph not found" });
      continue;
    }
    const commentId = ids.take();
    const marks = commentMarks(commentId);
    if ("deleteRow" in rewrite) {
      const result = inTable(xml, span.start) ? deleteRow(xml, span.start, revision, marks) : { xml, ok: false };
      if (!result.ok) {
        skipped.push({ edit: asEdit, reason: "table row not found" });
        continue;
      }
      xml = result.xml;
    } else {
      const text = paragraphText(span.xml);
      const hunks = [...rewrite.hunks].sort((a, b) => b.start - a.start);
      if (hunks.length === 0 || hunks.some((h) => text.slice(h.start, h.start + h.del.length) !== h.del)) {
        skipped.push({ edit: asEdit, reason: "the paragraph changed since the fix was drafted" });
        continue;
      }
      let paragraph = span.xml;
      hunks.forEach((hunk, index) => {
        const last = index === hunks.length - 1;
        const mark = { start: last ? marks.start : "", end: index === 0 ? marks.end : "" };
        paragraph = replaceInParagraph(paragraph, hunk.start, hunk.start + hunk.del.length, hunk.ins, revision, mark);
      });
      xml = xml.slice(0, span.start) + paragraph + xml.slice(span.end);
    }
    comments.push({ id: commentId, text: rewrite.comment, author: rewrite.author });
    applied += 1;
  }
  zip.file("word/document.xml", xml);
  addComments(zip, comments, date);
  return { buffer: zip.generate({ type: "nodebuffer", compression: "DEFLATE" }), applied, skipped };
}
