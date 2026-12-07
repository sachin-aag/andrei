import PizZip from "pizzip";

/**
 * Word list and heading numbers are not text: they come from
 * numbering.xml, so mammoth's raw text drops them. A bulleted IFU list then
 * reads as plain lines and an auto-numbered heading loses its "8.1".
 * This writes the label each numbered paragraph shows in Word into the
 * paragraph as a text run, so the checks see what a reader sees:
 * bullets become "- ", list items keep "1." / "a)", and heading-style
 * paragraphs get their number without the trailing dot ("8.1 Indications").
 */

type Level = { format: string; text: string; start: number; legal: boolean };
type NumPr = { numId: string; ilvl: number };

const attr = (xml: string, tag: string) => new RegExp(`<w:${tag}\\b[^>]*\\bw:val="([^"]*)"`).exec(xml)?.[1];

function parseLevels(xml: string): Map<number, Level> {
  const levels = new Map<number, Level>();
  for (const match of xml.matchAll(/<w:lvl\b[^>]*w:ilvl="(\d+)"[^>]*>([\s\S]*?)<\/w:lvl>/g)) {
    const body = match[2]!;
    levels.set(Number(match[1]), {
      format: attr(body, "numFmt") ?? "decimal",
      text: attr(body, "lvlText") ?? "",
      start: Number(attr(body, "start") ?? "1"),
      legal: /<w:isLgl\b/.test(body),
    });
  }
  return levels;
}

type Numbering = { levelsOf: (numId: string) => Map<number, Level> | undefined; counterKey: (numId: string) => string };

function parseNumbering(xml: string): Numbering {
  const abstract = new Map<string, Map<number, Level>>();
  for (const match of xml.matchAll(/<w:abstractNum\b[^>]*w:abstractNumId="(\d+)"[^>]*>([\s\S]*?)<\/w:abstractNum>/g)) {
    abstract.set(match[1]!, parseLevels(match[2]!));
  }
  const nums = new Map<string, { abstractId: string; overrides: Map<number, Level>; starts: Map<number, number> }>();
  for (const match of xml.matchAll(/<w:num\b[^>]*w:numId="(\d+)"[^>]*>([\s\S]*?)<\/w:num>/g)) {
    const body = match[2]!;
    const starts = new Map<number, number>();
    for (const o of body.matchAll(/<w:lvlOverride\b[^>]*w:ilvl="(\d+)"[^>]*>([\s\S]*?)<\/w:lvlOverride>/g)) {
      const start = attr(o[2]!, "startOverride");
      if (start) starts.set(Number(o[1]), Number(start));
    }
    nums.set(match[1]!, { abstractId: attr(body, "abstractNumId") ?? "", overrides: parseLevels(body), starts });
  }
  return {
    levelsOf(numId) {
      const num = nums.get(numId);
      if (!num) return undefined;
      const base = abstract.get(num.abstractId);
      if (!base) return undefined;
      const merged = new Map(base);
      for (const [ilvl, level] of num.overrides) merged.set(ilvl, level);
      for (const [ilvl, start] of num.starts) {
        const level = merged.get(ilvl);
        if (level) merged.set(ilvl, { ...level, start });
      }
      return merged;
    },
    // Each w:num is its own list instance with its own counters.
    counterKey: (numId) => numId,
  };
}

type Style = { numPr: Partial<NumPr>; basedOn?: string; heading: boolean };

function parseStyles(xml: string): Map<string, Style> {
  const styles = new Map<string, Style>();
  for (const match of xml.matchAll(/<w:style\b[^>]*w:styleId="([^"]+)"[^>]*>([\s\S]*?)<\/w:style>/g)) {
    const body = match[2]!;
    const name = attr(body, "name") ?? "";
    styles.set(match[1]!, {
      numPr: numPrIn(body),
      basedOn: attr(body, "basedOn"),
      heading: /^heading \d/i.test(name) || /^Heading\d/.test(match[1]!) || /<w:outlineLvl\b/.test(body),
    });
  }
  return styles;
}

function numPrIn(xml: string): Partial<NumPr> {
  const numPr = /<w:numPr>([\s\S]*?)<\/w:numPr>/.exec(xml)?.[1];
  if (!numPr) return {};
  const numId = attr(numPr, "numId");
  const ilvl = attr(numPr, "ilvl");
  return { ...(numId !== undefined ? { numId } : {}), ...(ilvl !== undefined ? { ilvl: Number(ilvl) } : {}) };
}

/** Style chain lookup: the nearest numId / ilvl wins, and whether any style in the chain is a heading. */
function styleNumbering(styles: Map<string, Style>, styleId: string | undefined): { numPr: Partial<NumPr>; heading: boolean } {
  const numPr: Partial<NumPr> = {};
  let heading = false;
  const seen = new Set<string>();
  let id = styleId;
  while (id && !seen.has(id)) {
    seen.add(id);
    const style = styles.get(id);
    if (!style) break;
    if (numPr.numId === undefined && style.numPr.numId !== undefined) numPr.numId = style.numPr.numId;
    if (numPr.ilvl === undefined && style.numPr.ilvl !== undefined) numPr.ilvl = style.numPr.ilvl;
    heading ||= style.heading;
    id = style.basedOn;
  }
  return { numPr, heading };
}

function roman(n: number): string {
  const table: [number, string][] = [[1000, "m"], [900, "cm"], [500, "d"], [400, "cd"], [100, "c"], [90, "xc"], [50, "l"], [40, "xl"], [10, "x"], [9, "ix"], [5, "v"], [4, "iv"], [1, "i"]];
  let out = "";
  for (const [value, digits] of table) while (n >= value) {
    out += digits;
    n -= value;
  }
  return out;
}

function letters(n: number): string {
  // Word repeats the letter past z: aa, bb, …
  const letter = String.fromCharCode(97 + ((n - 1) % 26));
  return letter.repeat(Math.floor((n - 1) / 26) + 1);
}

function formatNumber(n: number, format: string): string {
  switch (format) {
    case "lowerLetter": return letters(n);
    case "upperLetter": return letters(n).toUpperCase();
    case "lowerRoman": return roman(n);
    case "upperRoman": return roman(n).toUpperCase();
    case "decimalZero": return n < 10 ? `0${n}` : String(n);
    default: return String(n);
  }
}

/** The label Word shows for this level, given the running counters. */
function label(levels: Map<number, Level>, ilvl: number, counters: number[]): string | null {
  const level = levels.get(ilvl);
  if (!level || level.format === "none") return null;
  if (level.format === "bullet") return "-";
  const text = level.text.replace(/%(\d)/g, (_, d: string) => {
    const index = Number(d) - 1;
    const ref = levels.get(index);
    const value = counters[index] ?? ref?.start ?? 1;
    return formatNumber(value, level.legal || !ref ? "decimal" : ref.format);
  });
  return text.trim() || null;
}

const encode = (text: string) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** document.xml with each numbered paragraph's visible label written in as text. */
export function labelNumberedParagraphs(documentXml: string, numberingXml: string | null, stylesXml: string | null): string {
  if (!numberingXml) return documentXml;
  const numbering = parseNumbering(numberingXml);
  const styles = parseStyles(stylesXml ?? "");
  const counters = new Map<string, number[]>();

  return documentXml.replace(/<w:p\b(?!r)[^>]*?(?:\/>|>([\s\S]*?)<\/w:p>)/g, (paragraph, inner: string | undefined) => {
    if (inner === undefined) return paragraph;
    const pPr = /^\s*<w:pPr>[\s\S]*?<\/w:pPr>/.exec(inner)?.[0] ?? "";
    const direct = numPrIn(pPr);
    const fromStyle = styleNumbering(styles, attr(pPr, "pStyle"));
    const numId = direct.numId ?? fromStyle.numPr.numId;
    if (!numId || numId === "0") return paragraph;
    const ilvl = direct.ilvl ?? fromStyle.numPr.ilvl ?? 0;
    const levels = numbering.levelsOf(numId);
    if (!levels) return paragraph;
    // An empty numbered paragraph still advances Word's counter.
    const key = numbering.counterKey(numId);
    const running = counters.get(key) ?? [];
    running[ilvl] = running[ilvl] === undefined ? (levels.get(ilvl)?.start ?? 1) : running[ilvl]! + 1;
    running.length = ilvl + 1; // deeper levels restart
    for (let higher = 0; higher < ilvl; higher += 1) if (running[higher] === undefined) running[higher] = levels.get(higher)?.start ?? 1;
    counters.set(key, running);

    let text = label(levels, ilvl, running);
    if (!text) return paragraph;
    if (fromStyle.heading && text !== "-") text = text.replace(/[.)]$/, "");
    const run = `<w:r><w:t xml:space="preserve">${encode(text)} </w:t></w:r>`;
    const openEnd = paragraph.indexOf(">") + 1;
    const insertAt = openEnd + (pPr ? inner.indexOf(pPr) + pPr.length : 0);
    return paragraph.slice(0, insertAt) + run + paragraph.slice(insertAt);
  });
}

/** The DOCX with list labels written in, for text extraction only (never stored or patched). */
export function withVisibleNumbering(buffer: Buffer): Buffer {
  try {
    const zip = new PizZip(buffer);
    const numbering = zip.file("word/numbering.xml")?.asText() ?? null;
    if (!numbering) return buffer;
    const document = zip.file("word/document.xml")?.asText();
    if (!document) return buffer;
    const labelled = labelNumberedParagraphs(document, numbering, zip.file("word/styles.xml")?.asText() ?? null);
    if (labelled === document) return buffer;
    zip.file("word/document.xml", labelled);
    return zip.generate({ type: "nodebuffer" }) as Buffer;
  } catch {
    return buffer;
  }
}
