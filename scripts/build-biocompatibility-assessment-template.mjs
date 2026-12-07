/**
 * Builds templates/biocompatibility-assessment-template.docx from the demo
 * investigation template (Andrei branding).
 *
 *   node scripts/build-biocompatibility-assessment-template.mjs
 */
import fs from "node:fs";
import path from "node:path";
import PizZip from "pizzip";

const ROOT = process.cwd();
const SOURCE = path.join(ROOT, "templates/investigation-report-template.docx");
const DEST = path.join(
  ROOT,
  "templates/biocompatibility-assessment-template.docx"
);

function esc(text) {
  return text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
}

function rPr({ bold = false, sz = 20 } = {}) {
  return `<w:rPr>${bold ? "<w:b/><w:bCs/>" : ""}<w:sz w:val="${sz}"/><w:szCs w:val="${sz}"/></w:rPr>`;
}

function textRun(text, opts = {}) {
  return `<w:r>${rPr(opts)}<w:t xml:space="preserve">${esc(text)}</w:t></w:r>`;
}

function tagRun(tag, opts = {}) {
  return `<w:r>${rPr(opts)}<w:t xml:space="preserve">${tag}</w:t></w:r>`;
}

function para(runs, extraPPr = "") {
  return `<w:p><w:pPr><w:spacing w:before="80" w:after="80"/>${extraPPr}</w:pPr>${runs}</w:p>`;
}

function heading(text, sz = 24) {
  return para(textRun(text, { bold: true, sz }), `<w:spacing w:before="240" w:after="80"/>`);
}

function field(tag) {
  return para(tagRun(`{@${tag}}`));
}

function scalar(label, tag) {
  return para(
    `${textRun(`${label}: `, { bold: true })}${tagRun(`{${tag}}`)}`
  );
}

const body = [
  heading("Biocompatibility and Toxicology Assessment", 28),
  para(textRun("Design-selection assessment (ISO 10993-1:2025)", { sz: 18 })),
  scalar("BA Number", "documentNo"),
  scalar("Revision", "revision"),
  scalar("Device name", "deviceName"),
  scalar("Device family", "deviceFamily"),
  scalar("Indication", "indication"),
  scalar("Regulatory targets", "regulatoryTargets"),
  scalar("Development phase", "developmentPhase"),
  scalar("Evaluator", "evaluator"),
  scalar("Contact group", "contactNature"),
  scalar("Duration", "contactDuration"),
  scalar("Product class", "productClass"),
  heading("1. Purpose, Scope, and Document Control"),
  field("purposeXml"),
  heading("2. Device Description and Intended Use"),
  field("deviceXml"),
  heading("3. Contact Categorization"),
  field("contactXml"),
  field("checklistXml"),
  heading("4. Material and Component Inventory"),
  field("materialsXml"),
  field("materialsTableXml"),
  heading("5. Restricted-Substance Screen"),
  field("restrictedXml"),
  field("restrictedTableXml"),
  heading("6. Biological Evaluation Plan"),
  field("bepXml"),
  field("bepTableXml"),
  heading("7. Existing Data and Equivalence"),
  field("equivalenceXml"),
  heading("8. Chemical Characterization Plan"),
  field("chemistryXml"),
  heading("9. Toxicological Risk Assessment"),
  field("toxXml"),
  heading("10. Candidate Comparison Matrix"),
  field("candidatesXml"),
  field("candidatesTableXml"),
  heading("11. Biological Testing Summary and Gaps"),
  field("testingXml"),
  field("testingTableXml"),
  heading("12. Lifecycle Effects"),
  field("lifecycleXml"),
  heading("13. Residual Risk and Benefit-Risk"),
  field("residualXml"),
  heading("14. Conclusions, Selected Design, Change Triggers"),
  field("conclusionsXml"),
  heading("Appendices and References"),
  field("appendicesXml"),
].join("");

const documentXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"
  xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"
  xmlns:w14="http://schemas.microsoft.com/office/word/2010/wordml"
  xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing"
  xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"
  xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"
  xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006"
  xmlns:wps="http://schemas.microsoft.com/office/word/2010/wordprocessingShape"
  mc:Ignorable="w14">
  <w:body>
    ${body}
    <w:sectPr>
      <w:pgSz w:w="12240" w:h="15840"/>
      <w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440" w:header="720" w:footer="720" w:gutter="0"/>
    </w:sectPr>
  </w:body>
</w:document>`;

const source = fs.readFileSync(SOURCE);
const zip = new PizZip(source);
zip.file("word/document.xml", documentXml);
fs.writeFileSync(DEST, zip.generate({ type: "nodebuffer" }));
console.log(`Wrote ${path.relative(ROOT, DEST)}`);
