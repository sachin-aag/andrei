import mammoth from "mammoth";
import PizZip from "pizzip";
import { withVisibleNumbering } from "@/lib/dossier/docx-numbering";

export type VersionText = {
  body: string;
  /** Word page header and footer text (doc-control lines often live here). */
  headers: string;
  /** First page or first ~3,000 characters, for title-page rules. */
  firstPage: string;
  source: "docx" | "pdf_transcript" | "none";
};

/** Text of Word header/footer parts, one line per paragraph. */
export function docxHeaderFooterText(buffer: Buffer): string {
  try {
    const zip = new PizZip(buffer);
    return Object.keys(zip.files)
      .filter((name) => /^word\/(header|footer)\d*\.xml$/.test(name))
      .sort()
      .map((name) =>
        zip
          .file(name)!
          .asText()
          .replace(/<\/w:p>/g, "\n")
          .replace(/<w:tab\/>/g, " ")
          .replace(/<[^>]+>/g, "")
          .replace(/&amp;/g, "&")
          .replace(/&lt;/g, "<")
          .replace(/&gt;/g, ">")
          .replace(/&quot;/g, '"')
          .replace(/&apos;/g, "'")
      )
      .join("\n")
      .split("\n")
      .map((line) => line.trim())
      .filter(Boolean)
      .filter((line, index, all) => all.indexOf(line) === index)
      .join("\n");
  } catch {
    return "";
  }
}

export async function docxVersionText(buffer: Buffer): Promise<VersionText> {
  const { value } = await mammoth.extractRawText({ buffer: withVisibleNumbering(buffer) });
  const body = value
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean)
    .join("\n");
  return { body, headers: docxHeaderFooterText(buffer), firstPage: body.slice(0, 3000), source: "docx" };
}

