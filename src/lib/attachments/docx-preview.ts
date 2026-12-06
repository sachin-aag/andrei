import mammoth from "mammoth";
import PizZip from "pizzip";

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/**
 * Force non-fragment anchors to open in a new tab so clicks don't replace the
 * sandboxed preview iframe. In-document `#` links stay in-frame.
 */
export function openAnchorsInNewTab(html: string): string {
  return html.replace(/<a\b([^>]*)>/gi, (full, rawAttrs: string) => {
    const hrefMatch = rawAttrs.match(
      /\bhref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i
    );
    const href = (hrefMatch?.[1] ?? hrefMatch?.[2] ?? hrefMatch?.[3] ?? "").trim();
    if (!href || href.startsWith("#")) {
      return full;
    }

    const attrs = rawAttrs
      .replace(/\s+target\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, "")
      .replace(/\s+rel\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, "");
    return `<a${attrs} target="_blank" rel="noopener noreferrer">`;
  });
}

/**
 * Convert a `.docx` buffer into a self-contained, read-only HTML document for
 * inline preview. mammoth inlines images as `data:` URIs, so the result needs
 * no external resources. Intended to be served with a strict CSP and rendered
 * inside a sandboxed iframe (no scripts) — this is a viewer, not an editor.
 */
const INSERTED_STYLE = { id: "AndreiTrackedIns", name: "Andrei Tracked Insert" };
const DELETED_STYLE = { id: "AndreiTrackedDel", name: "Andrei Tracked Delete" };

function withRunStyle(run: string, styleId: string): string {
  const style = `<w:rStyle w:val="${styleId}"/>`;
  if (/<w:rPr>/.test(run)) return run.replace(/<w:rStyle\b[^>]*\/>/, "").replace("<w:rPr>", `<w:rPr>${style}`);
  return run.replace(/^<w:r(\s[^>]*)?>/, (open) => `${open}<w:rPr>${style}</w:rPr>`);
}

function styleRuns(xml: string, styleId: string): string {
  return xml.replace(/<w:r(?:\s[^>]*)?>[\s\S]*?<\/w:r>/g, (run) => withRunStyle(run, styleId));
}

/**
 * mammoth drops deleted text and shows inserted text as plain text. To show
 * Word tracked changes, turn each w:ins / w:del into runs with a marker
 * character style that the style map renders as <ins> / <del>. Row-level
 * markers (<w:del/> in w:trPr) are removed so the row still renders; its
 * text is wrapped in w:del runs and shows as deleted.
 */
export function docxWithVisibleTrackedChanges(buffer: Buffer): Buffer {
  const zip = new PizZip(buffer);
  const documentXml = zip.file("word/document.xml")?.asText();
  if (!documentXml) return buffer;
  const xml = documentXml
    .replace(/<w:del(?:\s[^>]*[^/])?>([\s\S]*?)<\/w:del>/g, (_, inner: string) =>
      styleRuns(inner.replace(/<w:delText(\s[^>]*)?>/g, "<w:t$1>").replace(/<\/w:delText>/g, "</w:t>"), DELETED_STYLE.id)
    )
    .replace(/<w:ins(?:\s[^>]*[^/])?>([\s\S]*?)<\/w:ins>/g, (_, inner: string) => styleRuns(inner, INSERTED_STYLE.id))
    // mammoth skips a row marked deleted; keep it, its text now styled as deleted.
    .replace(/<w:trPr>([\s\S]*?)<\/w:trPr>/g, (_, inner: string) => `<w:trPr>${inner.replace(/<w:(?:del|ins)\b[^>]*\/>/g, "")}</w:trPr>`);
  zip.file("word/document.xml", xml);
  const styles = zip.file("word/styles.xml")?.asText();
  if (styles) {
    const defs = [INSERTED_STYLE, DELETED_STYLE]
      .map((s) => `<w:style w:type="character" w:customStyle="1" w:styleId="${s.id}"><w:name w:val="${s.name}"/></w:style>`)
      .join("");
    zip.file("word/styles.xml", styles.replace("</w:styles>", `${defs}</w:styles>`));
  }
  return zip.generate({ type: "nodebuffer", compression: "DEFLATE" });
}

const TRACKED_CHANGES_STYLE_MAP = [
  `r[style-name='${INSERTED_STYLE.name}'] => ins`,
  `r[style-name='${DELETED_STYLE.name}'] => del`,
  // Comments render as numbered notes after the text.
  "comment-reference => sup",
];

const TRACKED_CHANGES_CSS = `
  ins { color: #166534; background: #dcfce7; text-decoration: underline; }
  del { color: #991b1b; background: #fee2e2; text-decoration: line-through; }
  sup a, a[id^="comment"] { color: #92400e; }
  dl, ol:last-of-type { font-size: 13px; color: #44403c; }`;

export async function docxBufferToPreviewHtml(
  buffer: Buffer,
  options: { title?: string; trackedChanges?: boolean } = {}
): Promise<string> {
  const { value: bodyHtml } = options.trackedChanges
    ? await mammoth.convertToHtml({ buffer: docxWithVisibleTrackedChanges(buffer) }, { styleMap: TRACKED_CHANGES_STYLE_MAP })
    : await mammoth.convertToHtml({ buffer });
  const title = escapeHtml(options.title ?? "Document preview");
  const safeBodyHtml = openAnchorsInNewTab(bodyHtml);

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>${title}</title>
<style>
  :root { color-scheme: light; }
  html, body { margin: 0; background: #ffffff; }
  body {
    color: #1a1a1a;
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
    font-size: 15px;
    line-height: 1.6;
    padding: 32px 40px;
    max-width: 880px;
    margin: 0 auto;
  }
  h1, h2, h3, h4, h5, h6 { line-height: 1.25; margin: 1.4em 0 0.5em; }
  p { margin: 0 0 0.9em; }
  img { max-width: 100%; height: auto; }
  table { border-collapse: collapse; width: 100%; margin: 1em 0; }
  th, td { border: 1px solid #d0d0d0; padding: 6px 10px; text-align: left; vertical-align: top; }
  ul, ol { padding-left: 1.4em; }
  a { color: #2d2a6e; }${options.trackedChanges ? TRACKED_CHANGES_CSS : ""}
</style>
</head>
<body>
${safeBodyHtml}
</body>
</html>`;
}
