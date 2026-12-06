import fs from "node:fs";
import path from "node:path";
import PizZip from "pizzip";
import { describe, expect, it } from "vitest";
import { docxVersionText } from "@/lib/dossier/docx-text";
import { MOCK_DOSSIER_DIR } from "@/lib/dossier/eval/mock-dossier";
import { composeFixes } from "@/lib/dossier/patch/compose";
import { applyParagraphRewrites, listDocxParagraphs, readDocumentXml } from "@/lib/dossier/patch/docx-patch";
import { wordHunks } from "@/lib/dossier/patch/word-diff";

const IFU = fs.readFileSync(path.join(MOCK_DOSSIER_DIR, "v1/07_ND-LB-201_Instructions_for_use.docx"));
const DATE = "2026-12-06T12:00:00Z";

describe("wordHunks", () => {
  it("keeps separate changes in one paragraph separate, on word boundaries", () => {
    const before = "The kit detects CT and NG in urine and rectal swabs. The limit of detection is 5 CFU/µL.";
    const after = "The kit detects CT and NG in urine. The limit of detection is 5.0 CFU/mL.";
    expect(wordHunks(before, after)).toEqual([
      { start: 29, del: "urine and rectal swabs. ", ins: "urine. " },
      { start: 79, del: "5 CFU/µL.", ins: "5.0 CFU/mL." },
    ]);
  });

  it("merges changes a word or two apart into one", () => {
    const before = "vaginal swabs, endocervical swabs and rectal swabs collected";
    const after = "vaginal swabs and endocervical swabs collected";
    expect(wordHunks(before, after)).toEqual([{ start: 13, del: ", endocervical swabs and rectal", ins: " and endocervical" }]);
  });

  it("returns nothing for identical text", () => {
    expect(wordHunks("same", "same")).toEqual([]);
  });
});

describe("composing fixes on one document", () => {
  const paragraphs = listDocxParagraphs(IFU);
  const intended = paragraphs.find((p) => p.text.includes("and rectal swabs collected"))!;
  const rectalRow = paragraphs.find((p) => p.text === "Rectal swab")!;

  const rectal = {
    id: "fix-rectal",
    edits: [
      { kind: "replace" as const, paragraph: intended.index, find: "vaginal swabs, endocervical swabs and rectal swabs collected", replace: "vaginal swabs and endocervical swabs collected" },
      { kind: "delete_row" as const, paragraph: rectalRow.index },
    ],
  };
  // Drafted after the rectal fix, against its result.
  const transport = {
    id: "fix-transport",
    edits: [{ kind: "replace" as const, paragraph: intended.index, find: "NeckarSwab transport medium", replace: "NeckarSwab Transport Medium (NSTM)" }],
  };

  it("replays fixes in order; the later one edits the text the earlier one left", () => {
    const result = composeFixes(paragraphs, [rectal, transport]);
    expect(result.applied).toEqual(["fix-rectal", "fix-transport"]);
    expect(result.broken).toEqual([]);
    const changed = result.paragraphs.find((p) => p.index === intended.index)!;
    expect(changed.fixIds).toEqual(["fix-rectal", "fix-transport"]);
    expect(changed.after).toContain("vaginal swabs and endocervical swabs collected in NeckarSwab Transport Medium (NSTM)");
    expect(changed.hunks.length).toBe(2);
    expect(result.paragraphs.find((p) => p.index === rectalRow.index)?.deleteRow).toBe(true);
    expect(result.working.find((p) => p.index === rectalRow.index)?.text).toBe("");
  });

  it("leaves out a fix whose text is gone, whole", () => {
    const result = composeFixes(paragraphs, [transport, { id: "stale", edits: [{ kind: "replace", paragraph: intended.index, find: "NeckarSwab transport medium", replace: "x" }] }]);
    expect(result.applied).toEqual(["fix-transport"]);
    expect(result.broken).toEqual([{ fixId: "stale", reason: 'its text "NeckarSwab transport medium" is no longer in the document' }]);
  });

  it("writes one tracked-change DOCX with both fixes, one comment per paragraph", async () => {
    const result = composeFixes(paragraphs, [rectal, transport]);
    const { buffer, applied, skipped } = applyParagraphRewrites(
      IFU,
      result.paragraphs.map((p) =>
        p.deleteRow
          ? { paragraph: p.index, deleteRow: true as const, author: "Andrei (AI-drafted)", comment: "rectal" }
          : { paragraph: p.index, hunks: p.hunks, author: "Andrei (AI-drafted)", comment: `fixes ${p.fixIds.join(", ")}` }
      ),
      DATE
    );
    expect({ applied, skipped }).toEqual({ applied: 2, skipped: [] });
    const xml = readDocumentXml(buffer);
    expect(xml.match(/<w:commentRangeStart /g)?.length).toBe(2);
    expect(new PizZip(buffer).file("word/comments.xml")!.asText()).toContain("fixes fix-rectal, fix-transport");
    const text = (await docxVersionText(buffer)).body;
    expect(text).toContain("vaginal swabs and endocervical swabs collected in NeckarSwab Transport Medium (NSTM)");
    expect(text).not.toMatch(/rectal swab/i);
    // Reads back as the composed text.
    expect(listDocxParagraphs(buffer).find((p) => p.index === intended.index)!.text).toBe(result.paragraphs.find((p) => p.index === intended.index)!.after);
  });
});
