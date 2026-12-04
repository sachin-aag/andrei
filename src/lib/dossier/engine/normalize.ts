/**
 * Canonicalisers: make formatting differences disappear, never real ones.
 * Module 6 near-miss controls require 10.0 = 10, FVU = first-void urine,
 * 15.09.2026 = 2026-09-15 and −25/−15 °C = −25 °C to −15 °C. Planted
 * issues require CTNG-O1 ≠ CTNG-01 and CTNG-1 ≠ CTNG-01, so identifiers
 * are compared exactly after whitespace / Unicode normalisation only.
 */

export function normalizeIdentifier(value: string): string {
  return value
    .normalize("NFKC")
    .replace(/[‐-―−]/g, "-")
    .replace(/\s+/g, "")
    .replace(/^[("'[]+|[)"'\].,;:]+$/g, "");
}

/** "1,392" → 1392, "10.0" → 10, "99.2" → 99.2. Null when not a number. */
export function parseNumber(value: string): number | null {
  const cleaned = value.replace(/[\s ]/g, "").replace(/,(?=\d{3}\b)/g, "").replace(/[−–]/g, "-");
  if (!/^-?\d+(\.\d+)?$/.test(cleaned)) return null;
  return Number(cleaned);
}

export function formatNumber(value: number): string {
  return Number.isInteger(value) ? String(value) : String(Number(value.toFixed(6)));
}

const UNIT_ALIASES: [RegExp, string][] = [
  [/^ifu\s*\/\s*ml$/i, "IFU/mL"],
  [/^cfu\s*\/\s*ml$/i, "CFU/mL"],
  [/^cfu\s*\/\s*[µμu]l$/i, "CFU/µL"],
  [/^ifu\s*\/\s*[µμu]l$/i, "IFU/µL"],
  [/^copies\s*\/\s*ml$/i, "copies/mL"],
  [/^copies\s*\/\s*[µμu]l$/i, "copies/µL"],
  [/^iu\s*\/\s*ml$/i, "IU/mL"],
];

/** Units are canonicalised by spelling only: CFU/µL and CFU/mL stay different. */
export function canonicalUnit(unit: string): string {
  const trimmed = unit.normalize("NFKC").trim();
  for (const [pattern, canonical] of UNIT_ALIASES) if (pattern.test(trimmed)) return canonical;
  return trimmed;
}

export type TemperatureRange = { min: number | null; max: number | null };

const DEG = String.raw`\s*°?\s*C`;
const NUM = String.raw`([−–-]?\s*\d+(?:[.,]\d+)?)`;

/**
 * "−25 °C to −15 °C", "−25/−15 °C", "2 °C – 8 °C", "2–8 °C", "≤ −15 °C",
 * "below −15 °C". Null when the text holds no temperature.
 */
export function parseTemperatureRange(text: string): TemperatureRange | null {
  const t = text.normalize("NFKC").replace(/−/g, "−");
  const num = (s: string) => Number(s.replace(/\s+/g, "").replace(/[−–]/g, "-").replace(",", "."));
  const range = new RegExp(`${NUM}(?:${DEG})?\\s*(?:to|–|—|-|/|and)\\s*${NUM}${DEG}`, "i").exec(t);
  if (range) {
    const a = num(range[1]!);
    const b = num(range[2]!);
    return { min: Math.min(a, b), max: Math.max(a, b) };
  }
  const upper = new RegExp(`(?:≤|<=|<|below|max(?:imum)?\\.?|not above|at or below)\\s*${NUM}${DEG}`, "i").exec(t);
  if (upper) return { min: null, max: num(upper[1]!) };
  const lower = new RegExp(`(?:≥|>=|>|above|min(?:imum)?\\.?|at least)\\s*${NUM}${DEG}`, "i").exec(t);
  if (lower) return { min: num(lower[1]!), max: null };
  return null;
}

export function sameTemperatureRange(a: TemperatureRange, b: TemperatureRange): boolean {
  return a.min === b.min && a.max === b.max;
}

export function formatTemperatureRange(range: TemperatureRange): string {
  if (range.min != null && range.max != null) return `${formatNumber(range.min)} °C to ${formatNumber(range.max)} °C`;
  if (range.max != null) return `≤ ${formatNumber(range.max)} °C`;
  if (range.min != null) return `≥ ${formatNumber(range.min)} °C`;
  return "";
}

/** "15.09.2026", "2026-09-15", "15 Sep 2026" → "2026-09-15". */
export { normalizeDocDate as normalizeDate } from "@/lib/dossier/classify/doc-control";

/** Percent to the number of decimals shown: 1,219/1,221 at 1 dp → 99.8. */
export function percentOf(numerator: number, denominator: number, decimals: number): number {
  if (denominator === 0) return Number.NaN;
  const factor = 10 ** decimals;
  return Math.round((numerator / denominator) * 100 * factor) / factor;
}

export function decimalsOf(value: string): number {
  const match = /\.(\d+)/.exec(value);
  return match ? match[1]!.length : 0;
}
