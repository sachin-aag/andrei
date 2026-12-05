/**
 * Differing middle of two strings, widened to whole words so Word shows
 * "5 CFU/µL" → "5.0 CFU/mL" rather than a scatter of single characters.
 */
export function minimalChange(find: string, replace: string): { prefix: number; del: string; ins: string } {
  let prefix = 0;
  while (prefix < find.length && prefix < replace.length && find[prefix] === replace[prefix]) prefix += 1;
  let suffix = 0;
  while (
    suffix < find.length - prefix &&
    suffix < replace.length - prefix &&
    find[find.length - 1 - suffix] === replace[replace.length - 1 - suffix]
  )
    suffix += 1;
  const boundary = (char: string | undefined) => char === undefined || /[\s,;()]/.test(char);
  while (prefix > 0 && !boundary(find[prefix - 1])) prefix -= 1;
  while (suffix > 0 && !boundary(find[find.length - suffix])) suffix -= 1;
  return { prefix, del: find.slice(prefix, find.length - suffix), ins: replace.slice(prefix, replace.length - suffix) };
}
