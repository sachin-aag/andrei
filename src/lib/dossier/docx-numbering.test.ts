import PizZip from "pizzip";
import { describe, expect, it } from "vitest";
import { labelNumberedParagraphs } from "@/lib/dossier/docx-numbering";
import { docxVersionText } from "@/lib/dossier/docx-text";
import { documentLines } from "@/lib/dossier/engine/text";

const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';

// Word's own shape: headings numbered through the style (%1 / %1.%2), a
// bullet list and a lettered list through direct numPr.
const NUMBERING = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:numbering ${W}>
<w:abstractNum w:abstractNumId="0"><w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="decimal"/><w:lvlText w:val="%1."/></w:lvl><w:lvl w:ilvl="1"><w:start w:val="1"/><w:numFmt w:val="decimal"/><w:lvlText w:val="%1.%2"/></w:lvl></w:abstractNum>
<w:abstractNum w:abstractNumId="1"><w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="bullet"/><w:lvlText w:val=""/></w:lvl><w:lvl w:ilvl="1"><w:start w:val="1"/><w:numFmt w:val="bullet"/><w:lvlText w:val="o"/></w:lvl></w:abstractNum>
<w:abstractNum w:abstractNumId="2"><w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="lowerLetter"/><w:lvlText w:val="%1)"/></w:lvl></w:abstractNum>
<w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num>
<w:num w:numId="2"><w:abstractNumId w:val="1"/></w:num>
<w:num w:numId="3"><w:abstractNumId w:val="2"/></w:num>
</w:numbering>`;

const STYLES = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:styles ${W}>
<w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/><w:pPr><w:numPr><w:numId w:val="1"/></w:numPr><w:outlineLvl w:val="0"/></w:pPr></w:style>
<w:style w:type="paragraph" w:styleId="Heading2"><w:name w:val="heading 2"/><w:basedOn w:val="Heading1"/><w:pPr><w:numPr><w:ilvl w:val="1"/></w:numPr><w:outlineLvl w:val="1"/></w:pPr></w:style>
<w:style w:type="paragraph" w:styleId="ListParagraph"><w:name w:val="List Paragraph"/></w:style>
</w:styles>`;

const p = (text: string, pPr = "") => `<w:p>${pPr ? `<w:pPr>${pPr}</w:pPr>` : ""}<w:r><w:t xml:space="preserve">${text}</w:t></w:r></w:p>`;
const heading = (level: 1 | 2, text: string) => p(text, `<w:pStyle w:val="Heading${level}"/>`);
const bullet = (text: string, ilvl = 0) => p(text, `<w:pStyle w:val="ListParagraph"/><w:numPr><w:ilvl w:val="${ilvl}"/><w:numId w:val="2"/></w:numPr>`);
const lettered = (text: string) => p(text, `<w:numPr><w:ilvl w:val="0"/><w:numId w:val="3"/></w:numPr>`);

const BODY = [
  heading(1, "Device description"),
  p("A spinal cage."),
  heading(1, "Intended purpose"),
  heading(2, "Indications"),
  bullet("Degenerative disc disease at one or two levels from L2 to S1"),
  bullet("Spondylolisthesis up to grade I", 1),
  heading(2, "Contraindications"),
  lettered("Active infection"),
  lettered("Osteoporosis"),
].join("");

const documentXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document ${W}><w:body>${BODY}</w:body></w:document>`;

function docx(withNumbering = true): Buffer {
  const zip = new PizZip();
  zip.file("[Content_Types].xml", `<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>`);
  zip.file("_rels/.rels", `<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>`);
  zip.file("word/_rels/document.xml.rels", `<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>${withNumbering ? '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/numbering" Target="numbering.xml"/>' : ""}</Relationships>`);
  zip.file("word/document.xml", documentXml);
  zip.file("word/styles.xml", STYLES);
  if (withNumbering) zip.file("word/numbering.xml", NUMBERING);
  return zip.generate({ type: "nodebuffer" }) as Buffer;
}

describe("Word list and heading numbers in extracted text", () => {
  it("writes bullets, lettered items and heading numbers as Word shows them", async () => {
    const { body } = await docxVersionText(docx());
    expect(body.split("\n")).toEqual([
      "1 Device description",
      "A spinal cage.",
      "2 Intended purpose",
      "2.1 Indications",
      "- Degenerative disc disease at one or two levels from L2 to S1",
      "- Spondylolisthesis up to grade I",
      "2.2 Contraindications",
      "a) Active infection",
      "b) Osteoporosis",
    ]);
  });

  it("gives the section finder the auto-numbered headings", async () => {
    const text = await docxVersionText(docx());
    const view = documentLines({ text });
    expect(view.sections.map((s) => `${s.number} ${s.title}`)).toEqual([
      "1 Device description",
      "2 Intended purpose",
      "2.1 Indications",
      "2.2 Contraindications",
    ]);
  });

  it("leaves a document without numbering.xml unchanged", async () => {
    const { body } = await docxVersionText(docx(false));
    expect(body.split("\n")[0]).toBe("Device description");
  });

  it("restarts deeper levels when a higher level moves on", () => {
    const xml = [heading(1, "A"), heading(2, "A1"), heading(2, "A2"), heading(1, "B"), heading(2, "B1")].join("");
    const out = labelNumberedParagraphs(xml, NUMBERING, STYLES);
    const labels = [...out.matchAll(/<w:t xml:space="preserve">([^<]*) <\/w:t>/g)].map((m) => m[1]);
    expect(labels).toEqual(["1", "1.1", "1.2", "2", "2.1"]);
  });
});
