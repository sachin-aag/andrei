import type { DocxParagraph } from "@/lib/dossier/patch/docx-patch";
import { minimalChange, wordHunks, type Hunk } from "@/lib/dossier/patch/word-diff";

/**
 * Combines the fixes applied to one document's working copy (P9b). Each fix
 * was drafted against the text with the earlier fixes already in, so they
 * replay in order on the paragraph text. A fix whose text is no longer
 * there (an earlier fix it built on was removed) is left out whole, never
 * half-applied. The result is one change per paragraph, against the
 * original text, for the tracked-change DOCX and the Viewer.
 */

export type ComposeEdit =
  | { kind: "replace"; paragraph: number; find: string; replace: string; reason?: string }
  | { kind: "delete_row"; paragraph: number; reason?: string };

export type ComposeFix = { id: string; edits: ComposeEdit[] };

export type ComposedParagraph = {
  index: number;
  before: string;
  after: string;
  deleteRow: boolean;
  fixIds: string[];
  hunks: Hunk[];
};

export type Composition = {
  paragraphs: ComposedParagraph[];
  applied: string[];
  broken: { fixId: string; reason: string }[];
  /** The document as the next fix sees it: changed text in, deleted rows emptied. */
  working: DocxParagraph[];
};

type Touch = { fixIds: Set<string>; edits: { at: number; find: string; replace: string }[]; deleteRow: boolean };

export function composeFixes(paragraphs: DocxParagraph[], fixes: ComposeFix[]): Composition {
  const byIndex = new Map(paragraphs.map((p) => [p.index, p]));
  const text = new Map<number, string>();
  const touched = new Map<number, Touch>();
  const applied: string[] = [];
  const broken: Composition["broken"] = [];
  const current = (index: number) => text.get(index) ?? byIndex.get(index)?.text ?? "";

  for (const fix of fixes) {
    const nextText = new Map<number, string>();
    const steps: { index: number; at: number; find: string; replace: string; deleteRow: boolean }[] = [];
    let reason: string | null = null;
    for (const edit of fix.edits) {
      const paragraph = byIndex.get(edit.paragraph);
      if (!paragraph) {
        reason = "points at a paragraph that is not in the document";
        break;
      }
      if (touched.get(edit.paragraph)?.deleteRow || steps.some((s) => s.index === edit.paragraph && s.deleteRow)) {
        reason = "changes a table row another fix deletes";
        break;
      }
      if (edit.kind === "delete_row") {
        if (!paragraph.inTable) {
          reason = "deletes a row outside a table";
          break;
        }
        steps.push({ index: edit.paragraph, at: 0, find: "", replace: "", deleteRow: true });
        continue;
      }
      const now = nextText.get(edit.paragraph) ?? current(edit.paragraph);
      const at = edit.find ? now.indexOf(edit.find) : -1;
      if (at < 0 || now.indexOf(edit.find, at + 1) >= 0) {
        reason = at < 0 ? `its text "${edit.find}" is no longer in the document` : `its text "${edit.find}" is no longer unique`;
        break;
      }
      nextText.set(edit.paragraph, now.slice(0, at) + edit.replace + now.slice(at + edit.find.length));
      steps.push({ index: edit.paragraph, at, find: edit.find, replace: edit.replace, deleteRow: false });
    }
    if (reason) {
      broken.push({ fixId: fix.id, reason });
      continue;
    }
    for (const [index, value] of nextText) text.set(index, value);
    for (const step of steps) {
      const touch = touched.get(step.index) ?? { fixIds: new Set<string>(), edits: [], deleteRow: false };
      touch.fixIds.add(fix.id);
      if (step.deleteRow) touch.deleteRow = true;
      else touch.edits.push({ at: step.at, find: step.find, replace: step.replace });
      touched.set(step.index, touch);
    }
    applied.push(fix.id);
  }

  const composed: ComposedParagraph[] = [];
  for (const [index, touch] of [...touched].sort((a, b) => a[0] - b[0])) {
    const before = byIndex.get(index)!.text;
    const after = touch.deleteRow ? "" : current(index);
    let hunks: Hunk[] = [];
    if (!touch.deleteRow) {
      if (touch.edits.length === 1) {
        // One edit: the same word-widened change a single fix always made.
        const [edit] = touch.edits;
        const change = minimalChange(edit!.find, edit!.replace);
        hunks = change.del || change.ins ? [{ start: edit!.at + change.prefix, del: change.del, ins: change.ins }] : [];
      } else {
        hunks = wordHunks(before, after);
      }
      if (hunks.length === 0) continue;
    }
    composed.push({ index, before, after, deleteRow: touch.deleteRow, fixIds: [...touch.fixIds], hunks });
  }

  const working = paragraphs.map((p) => {
    const touch = touched.get(p.index);
    if (!touch) return p;
    return { ...p, text: touch.deleteRow ? "" : current(p.index) };
  });
  return { paragraphs: composed, applied, broken, working };
}
