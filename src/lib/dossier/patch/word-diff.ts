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

/** One changed stretch of a paragraph: `del` at `start` in the old text becomes `ins`. */
export type Hunk = { start: number; del: string; ins: string };

const TOKEN = /\s+|[,;()]|[^\s,;()]+/g;
const MAX_CELLS = 400_000;

/**
 * Word-level changes from `before` to `after`, as separate hunks, so two
 * fixes in one paragraph show as two tracked changes rather than one long
 * crossed-out sentence. Changes at most two words apart are merged.
 */
export function wordHunks(before: string, after: string): Hunk[] {
  if (before === after) return [];
  const a = before.match(TOKEN) ?? [];
  const b = after.match(TOKEN) ?? [];
  if (a.length * b.length > MAX_CELLS) {
    const change = minimalChange(before, after);
    return [{ start: change.prefix, del: change.del, ins: change.ins }];
  }
  // LCS table from the end.
  const width = b.length + 1;
  const lcs = new Uint32Array((a.length + 1) * width);
  for (let i = a.length - 1; i >= 0; i -= 1) {
    for (let j = b.length - 1; j >= 0; j -= 1) {
      lcs[i * width + j] = a[i] === b[j] ? lcs[(i + 1) * width + j + 1]! + 1 : Math.max(lcs[(i + 1) * width + j]!, lcs[i * width + j + 1]!);
    }
  }
  const hunks: Hunk[] = [];
  let i = 0;
  let j = 0;
  let offset = 0;
  let open: Hunk | null = null;
  const flush = () => {
    if (open) hunks.push(open);
    open = null;
  };
  while (i < a.length || j < b.length) {
    if (i < a.length && j < b.length && a[i] === b[j]) {
      flush();
      offset += a[i]!.length;
      i += 1;
      j += 1;
      continue;
    }
    if (!open) open = { start: offset, del: "", ins: "" };
    if (j < b.length && (i >= a.length || lcs[i * width + j + 1]! >= lcs[(i + 1) * width + j]!)) {
      (open as Hunk).ins += b[j]!;
      j += 1;
    } else {
      (open as Hunk).del += a[i]!;
      offset += a[i]!.length;
      i += 1;
    }
  }
  flush();
  // Changes a word or two apart read better as one change.
  const merged: Hunk[] = [];
  for (const hunk of hunks) {
    const last = merged[merged.length - 1];
    const gap = last ? before.slice(last.start + last.del.length, hunk.start) : "";
    if (last && gap.length <= 16 && gap.trim().split(/\s+/).filter(Boolean).length <= 2) {
      last.del += gap + hunk.del;
      last.ins += gap + hunk.ins;
    } else {
      merged.push({ ...hunk });
    }
  }
  return merged;
}
