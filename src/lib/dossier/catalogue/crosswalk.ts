import { formatCatalogueRef, parseCatalogueRef, resolveCatalogueRef } from "@/lib/dossier/catalogue";
import type { Framework } from "@/lib/dossier/frameworks";

/**
 * IVDR requirement → the requirement in another framework that the same
 * check result rests on (plan 2). One reviewed row per mapping, keyed by
 * the IVDR catalogue row the check cites; never derived from section
 * numbers (the workbook's MDR_vs_IVDR warning). A shared check keeps writing
 * its IVDR refs; the engine adds the mapped refs of every other active framework.
 */
export const CROSSWALK: Partial<Record<Exclude<Framework, "ivdr">, Readonly<Record<string, readonly string[]>>>> = {
  /**
   * IVDR → FDA (draft, RA review pending). [] is a reviewed "no US
   * equivalent": a finding resting only on such rows is EU-only.
   */
  us: {
    // Identity and names
    "T-1.1(a)": ["807.92(a)(2)", "809.10(b)(1)"],
    "G-20.2(a)": ["809.10(a)(1)"],
    "T-1.1(b)": [],
    "T-1.1(f)": [],
    "T-1.1(l)": ["830.310"],
    "G-20.2(g)": ["801.20", "801.40"],
    "G-20.2(e)": ["809.10(a)(4)"],
    // EU-only artefacts: DoC, SSP, NB certificate, classification annexes
    "LA-DoC": [],
    "LA-SSP": [],
    "LA-NB-CERT": [],
    "LA-AVIII": [],
    "LA-AIX4": [],
    "LA-AIX5.1": [],
    // Intended purpose, specimens, users
    "G-20.4.1(c)": ["809.10(b)(2)", "IFU-3881"],
    "T-1.1(c)(i)": ["807.92(a)(5)", "IFU-3881"],
    "T-1.1(c)(ii)": ["807.92(a)(5)", "IFU-3881"],
    "T-1.1(c)(vi)": ["809.10(b)(2)", "IFU-3881"],
    "T-1.1(c)(vii)": ["807.92(a)(5)", "IFU-3881"],
    "T-1.1(c)(viii)": ["809.10(b)(2)", "IFU-3881"],
    "G-20.4.1(q)": ["809.10(b)(7)"],
    "T-6.1.1": ["809.10(b)(7)", "807.92(b)(1)"],
    "G-20.2(q)": ["809.10(a)(2)"],
    "G-20.4.1(e)": ["809.10(b)(2)"],
    // Warnings, interference, performance
    "G-20.1(g)": ["809.10(b)(5)(ii)"],
    "G-20.4.1(n)": ["809.10(b)(5)(ii)", "809.10(b)(10)"],
    "G-4(c)": ["809.10(b)(5)(ii)"],
    "G-20.4.1(ab)": ["809.10(b)(10)"],
    "T-6.1.2.3": ["807.92(b)(1)"],
    "G-20.4.1(w)": ["809.10(b)(12)"],
    "G-9.1(a)": ["807.92(b)(1)"],
    "T-6.1.3": ["807.92(b)(1)"],
    "G-20.4.1(x)": ["809.10(b)(12)"],
    "G-20.4.1(z)": ["809.10(b)(12)"],
    "G-9.1(b)": ["807.92(b)(2)"],
    "G-9.3": ["809.10(b)(8)"],
    "T-6.1.2.4": ["807.92(b)(1)"],
    "G-20.4.1(u)": ["809.10(b)(8)"],
    // Storage
    "G-20.2(k)": ["809.10(a)(5)"],
    "G-20.4.1(k)": ["809.10(b)(5)(iv)"],
    // Revisions and document control
    "G-20.4.1(ae)": ["809.10(b)(15)"],
    "T-0": [],
    "T-4(a)": [],
    "T-4(d)": [],
    "T-6.5(b)": [],
    // Performance evaluation and post-market: EU constructs
    "T-6.2(a)": [],
    "T-6.2(b)": ["807.92(b)(2)"],
    "PE-1.2.1": [],
    "PE-1.2.3": ["807.92(b)(2)"],
    "PE-1.3.2": [],
    "PE-2.3.2": [],
    "PE-B.5.2": [],
    "PE-B.8": [],
    "PM-1(b)-x": [],
    "PM-2(a)": [],
    "PM-2(b)": [],
    // GSPR design rows the SLOT check cites for missing EU documents
    "G-4(a)": [],
    "G-10.1": [],
    "G-10.2": [],
    "G-10.3": [],
    "G-10.4": [],
    "G-11.1": [],
    "G-11.4": [],
    "G-11.5": [],
    "T-3.2(a)": [],
    "T-3.2(b)": [],
  },
};

/** Whether the crosswalk into `framework` has a reviewed row for every given IVDR ref. */
export function crosswalkHasRows(refs: readonly string[], framework: Exclude<Framework, "ivdr">): boolean {
  const table = CROSSWALK[framework];
  return Boolean(table) && refs.every((ref) => (resolveCatalogueRef(ref)?.id ?? parseCatalogueRef(ref).id) in table!);
}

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
