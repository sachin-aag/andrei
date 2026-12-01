/**
 * Resolves document references in free text ("DoC ND-QA-901 rev 0.3 item 3
 * vs DD §2.1(ii), IFU §1") to logical doc numbers. Shared by the answer-key
 * import and eval scoring so both read references the same way.
 */

const DOC_NUMBER = /\b([A-Z]{2,3}-[A-Z]{2,4}-\d{3})\b/g;

export function docNumbersIn(
  text: string,
  abbreviations: Record<string, string>
): string[] {
  const found = new Set<string>();
  for (const match of text.matchAll(DOC_NUMBER)) found.add(match[1]);
  for (const [abbr, docNumber] of Object.entries(abbreviations)) {
    const escaped = abbr.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    // Acronyms are case-sensitive (PER ≠ "performance"); words are not.
    const flags = /^[A-Z][A-Za-z]*[A-Z]$|^[A-Z]{2,}$/.test(abbr) ? "" : "i";
    if (new RegExp(`(?<![A-Za-z])${escaped}(?![A-Za-z])`, flags).test(text)) {
      found.add(docNumber);
    }
  }
  return [...found].sort();
}

/** Values quoted with straight or curly single quotes. */
export function quotedValues(text: string): string[] {
  const values: string[] = [];
  for (const match of text.matchAll(/['‘]([^'’]{2,80})['’]/g)) {
    values.push(match[1].trim());
  }
  return values;
}
