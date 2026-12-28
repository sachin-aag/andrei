/**
 * Clones the demo investigation and design-verification Word templates and
 * rebrands the chrome for LanceSoft. Body placeholders stay identical so
 * export keeps working.
 *
 *   node scripts/build-lancesoft-templates.mjs
 *
 * PizZip is used (not Python zipfile) so [Content_Types].xml stays the first
 * entry — Word rejects the file otherwise.
 */
import fs from "node:fs";
import path from "node:path";
import PizZip from "pizzip";

const ROOT = process.cwd();
const LOGO = path.join(ROOT, "public/logo-lancesoft-mark.png");

const JOBS = [
  {
    source: "templates/investigation-report-template.docx",
    dest: "templates/lancesoft-investigation-report-template.docx",
    stripInvestigationSop: true,
    headerTitle: "Investigation Report",
  },
  {
    source: "templates/design-verification-report-template.docx",
    dest: "templates/lancesoft-design-verification-report-template.docx",
    stripInvestigationSop: false,
    headerTitle: "Design Verification Report",
  },
  {
    source: "templates/generic-document-template.docx",
    dest: "templates/lancesoft-generic-document-template.docx",
    stripInvestigationSop: true,
    headerTitle: "Document",
  },
  {
    source: "templates/biocompatibility-assessment-template.docx",
    dest: "templates/lancesoft-biocompatibility-assessment-template.docx",
    stripInvestigationSop: true,
    headerTitle: "Biocompatibility Assessment",
  },
];

function rebrandHeader(xml, headerTitle) {
  return xml
    .replaceAll("<w:t>Andrei</w:t>", "<w:t>LanceSoft</w:t>")
    .replaceAll("<w:t>Investigation Report</w:t>", `<w:t>${headerTitle}</w:t>`);
}

function rebrandFooter(xml, stripInvestigationSop) {
  let next = xml.replaceAll(
    "<w:t>Andrei — Document Review</w:t>",
    "<w:t>LanceSoft Inc.</w:t>"
  );
  if (stripInvestigationSop) {
    next = next
      .replaceAll("<w:t>SOP</w:t>", "<w:t></w:t>")
      .replaceAll("<w:t>/DP/QA/008/F04</w:t>", "<w:t></w:t>")
      .replaceAll("<w:t>-R0</w:t>", "<w:t></w:t>")
      .replaceAll("<w:t>2</w:t>", "<w:t></w:t>");
  } else {
    next = next
      .replaceAll("<w:t>SOP</w:t>", "<w:t></w:t>")
      .replaceAll("<w:t>/DVR</w:t>", "<w:t></w:t>")
      .replaceAll("<w:t>-R0</w:t>", "<w:t></w:t>")
      .replaceAll("<w:t>2</w:t>", "<w:t></w:t>");
  }
  return next;
}

function build({ source, dest, stripInvestigationSop, headerTitle }) {
  const zip = new PizZip(fs.readFileSync(path.join(ROOT, source)));
  const header2 = zip.file("word/header2.xml")?.asText();
  const footer1 = zip.file("word/footer1.xml")?.asText();
  if (!header2 || !footer1) {
    throw new Error(`${source} is missing header2/footer1`);
  }
  zip.file("word/header2.xml", rebrandHeader(header2, headerTitle));
  zip.file("word/footer1.xml", rebrandFooter(footer1, stripInvestigationSop));
  zip.file("word/media/image1.png", fs.readFileSync(LOGO));
  fs.writeFileSync(
    path.join(ROOT, dest),
    zip.generate({ type: "nodebuffer", compression: "DEFLATE" })
  );
  console.log(`wrote ${dest}`);
}

for (const job of JOBS) build(job);
