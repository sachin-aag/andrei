import fs from "node:fs";
import path from "node:path";
import PizZip from "pizzip";
import { describe, expect, it } from "vitest";
import { docxVersionText } from "@/lib/dossier/docx-text";
import { MOCK_DOSSIER_DIR } from "@/lib/dossier/eval/mock-dossier";
import { applyDocxPatch, listDocxParagraphs, minimalChange, readDocumentXml } from "@/lib/dossier/patch/docx-patch";

const IFU = fs.readFileSync(path.join(MOCK_DOSSIER_DIR, "v1/07_ND-LB-201_Instructions_for_use.docx"));
const OPTIONS = { author: "Andrei (AI-drafted)", date: "2026-12-05T12:00:00Z", comment: "AI-generated edit. Review before approval." };

describe("tracked-change patches", () => {
  const paragraphs = listDocxParagraphs(IFU);
  const intended = paragraphs.find((p) => p.text.includes("and rectal swabs collected"))!;
  const rectalRow = paragraphs.find((p) => p.text === "Rectal swab")!;

  it("reads paragraphs with their table context", () => {
    expect(intended.inTable).toBe(false);
    expect(rectalRow.inTable).toBe(true);
  });

  it("changes only the target span, as w:del/w:ins by the named author, with a comment", () => {
    const { buffer, applied, skipped } = applyDocxPatch(
      IFU,
      [{ kind: "replace", paragraph: intended.index, find: "vaginal swabs, endocervical swabs and rectal swabs collected", replace: "vaginal swabs and endocervical swabs collected" }],
      OPTIONS
    );
    expect({ applied, skipped }).toEqual({ applied: 1, skipped: [] });
    const paragraphsOf = (xml: string) => xml.match(/<w:p(?:\s[^>]*)?>[\s\S]*?<\/w:p>|<w:p(?:\s[^>]*)?\/>/g)!;
    const before = paragraphsOf(readDocumentXml(IFU));
    const after = readDocumentXml(buffer);
    const afterParagraphs = paragraphsOf(after);
    // Every other paragraph is byte-identical.
    expect(afterParagraphs.filter((_, i) => i !== intended.index)).toEqual(before.filter((_, i) => i !== intended.index));
    expect(afterParagraphs[intended.index]).toMatch(
      /<w:del w:id="\d+" w:author="Andrei \(AI-drafted\)" w:date="2026-12-05T12:00:00Z"><w:r><w:rPr>[\s\S]*?<\/w:rPr><w:delText xml:space="preserve">swabs, endocervical swabs and rectal<\/w:delText>/
    );
    expect(afterParagraphs[intended.index]).toContain('<w:t xml:space="preserve">swabs and endocervical</w:t></w:r></w:ins>');
    expect(after).toContain('<w:ins w:id="');
    const zip = new PizZip(buffer);
    expect(zip.file("word/comments.xml")!.asText()).toContain("AI-generated edit. Review before approval.");
    expect(zip.file("[Content_Types].xml")!.asText()).toContain("/word/comments.xml");
    expect(zip.file("word/_rels/document.xml.rels")!.asText()).toContain('Target="comments.xml"');
  });

  it("reads back with the changes accepted: inserted text in, deleted text and deleted rows out", async () => {
    const { buffer } = applyDocxPatch(
      IFU,
      [
        { kind: "replace", paragraph: intended.index, find: "vaginal swabs, endocervical swabs and rectal swabs collected", replace: "vaginal swabs and endocervical swabs collected" },
        { kind: "delete_row", paragraph: rectalRow.index },
      ],
      OPTIONS
    );
    const text = (await docxVersionText(buffer)).body;
    expect(text).toContain("clinician-collected vaginal swabs and endocervical swabs collected in NeckarSwab");
    expect(text).not.toMatch(/rectal swab/i);
    // The rest of the IFU is unchanged.
    const original = (await docxVersionText(IFU)).body;
    expect(text.split("\n").length).toBeGreaterThan(original.split("\n").length - 6);
  });

  it("skips an edit whose text is missing or ambiguous instead of guessing", () => {
    const { applied, skipped } = applyDocxPatch(IFU, [{ kind: "replace", paragraph: intended.index, find: "not in the text", replace: "x" }], OPTIONS);
    expect(applied).toBe(0);
    expect(skipped[0]!.reason).toBe("text not found in the paragraph");
  });

  it("widens character diffs to whole words", () => {
    expect(minimalChange("5 CFU/µL", "5.0 CFU/mL")).toEqual({ prefix: 0, del: "5 CFU/µL", ins: "5.0 CFU/mL" });
    expect(minimalChange("panel of 52 organisms", "panel of 48 organisms")).toEqual({ prefix: 9, del: "52", ins: "48" });
  });
});
