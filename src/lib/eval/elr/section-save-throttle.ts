/**
 * Coalesce Langfuse upserts during continuous section autosave.
 *
 * PATCH (1.5s debounce while typing) is `coalesced`: skip when the planned
 * payload is unchanged, and at most one write per section every
 * {@link SECTION_SAVE_CAPTURE_COOLDOWN_MS} when it did change. POST
 * (`navigator.sendBeacon` / keepalive on unload) is `immediate`: always
 * write a changed payload so the last edit is not dropped.
 *
 * The map is process-local. Vercel cold starts reset it, which can allow one
 * extra upsert per instance — cheaper than a DB round-trip, and unchanged
 * fingerprints still skip. Unload POST is the durable flush.
 */

/** Middle of the 2–3 minute window asked for live QA (12 versions / minute). */
export const SECTION_SAVE_CAPTURE_COOLDOWN_MS = 150_000;

export type SectionSaveCaptureFlush = "immediate" | "coalesced";

type ThrottleEntry = {
  at: number;
  fingerprint: string;
};

const lastBySection = new Map<string, ThrottleEntry>();
const MAX_ENTRIES = 500;

function sectionKey(reportId: string, section: string): string {
  return `${reportId}\0${section}`;
}

export function shouldSkipSectionSaveCapture(input: {
  reportId: string;
  section: string;
  fingerprint: string;
  flush: SectionSaveCaptureFlush;
  now?: number;
  cooldownMs?: number;
}): boolean {
  if (!input.fingerprint) return true;
  const prev = lastBySection.get(sectionKey(input.reportId, input.section));
  if (!prev) return false;
  if (prev.fingerprint === input.fingerprint) return true;
  if (input.flush === "immediate") return false;
  const now = input.now ?? Date.now();
  const cooldown = input.cooldownMs ?? SECTION_SAVE_CAPTURE_COOLDOWN_MS;
  return now - prev.at < cooldown;
}

export function recordSectionSaveCapture(input: {
  reportId: string;
  section: string;
  fingerprint: string;
  now?: number;
}): void {
  if (lastBySection.size >= MAX_ENTRIES) {
    const oldest = lastBySection.keys().next().value;
    if (oldest !== undefined) lastBySection.delete(oldest);
  }
  lastBySection.set(sectionKey(input.reportId, input.section), {
    at: input.now ?? Date.now(),
    fingerprint: input.fingerprint,
  });
}

export function resetSectionSaveCaptureThrottleForTests(): void {
  lastBySection.clear();
}
