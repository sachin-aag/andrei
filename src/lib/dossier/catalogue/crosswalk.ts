import { formatCatalogueRef, parseCatalogueRef, resolveCatalogueRef } from "@/lib/dossier/catalogue";
import type { Framework } from "@/lib/dossier/frameworks";

/**
 * IVDR requirement → the requirement in another framework that the same
 * check result rests on (plan 2). One reviewed row per mapping, keyed by
 * the IVDR catalogue row the check cites; never derived from section
 * numbers (the workbook's MDR_vs_IVDR warning). A shared check keeps writing
 * its IVDR refs; the engine adds the mapped refs of every other active framework.
 */
export const CROSSWALK: Partial<Record<Exclude<Framework, "ivdr">, Readonly<Record<string, readonly string[]>>>> = {};

/** Refs in `framework` for the IVDR refs a finding cites (formatted, deduplicated). */
export function crosswalkRefs(refs: readonly string[], framework: Exclude<Framework, "ivdr">): string[] {
  const table = CROSSWALK[framework];
  if (!table) return [];
  const out = new Set<string>();
  for (const ref of refs) {
    if (parseCatalogueRef(ref).framework !== "ivdr") continue;
    const row = resolveCatalogueRef(ref);
    for (const id of (row && table[row.id]) ?? table[parseCatalogueRef(ref).id] ?? []) out.add(formatCatalogueRef(framework, id));
  }
  return [...out];
}
