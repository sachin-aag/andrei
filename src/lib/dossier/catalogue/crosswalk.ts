import { formatCatalogueRef, getCatalogueRow, parseCatalogueRef, resolveCatalogueRef, rowFitsProduct } from "@/lib/dossier/catalogue";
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
   * IVDR → MDR (draft, RA review pending), seeded from the IVDR workbook's
   * mdrEquivalent column and read against the MDR text. [] is a reviewed
   * "no MDR equivalent" (specimens, scientific validity, metrological
   * traceability): IVD-only constructs.
   */
  mdr: {
    "T-1.1(a)": ["II-1.1(a)"],
    "G-20.2(a)": ["I-23.2(a)"],
    "T-1.1(b)": ["II-1.1(b)"],
    "T-1.1(f)": ["II-1.1(f)", "Annex VIII"],
    "T-1.1(l)": ["II-1.1(i)"],
    "G-20.2(g)": ["I-23.2(h)"],
    "G-20.2(e)": ["I-23.2(q)"],
    "LA-DoC": ["Annex IV"],
    "LA-SSP": ["Art.32(2)"],
    "LA-NB-CERT": ["Art.56"],
    "LA-AVIII": ["Annex VIII"],
    "LA-AIX4": ["Annex IX-4"],
    "LA-AIX5.1": [],
    "G-20.4.1(c)": ["I-23.4(b)"],
    "T-1.1(c)(i)": ["II-1.1(c)"],
    "T-1.1(c)(ii)": [],
    "T-1.1(c)(vi)": [],
    "T-1.1(c)(vii)": ["II-1.1(c)"],
    "T-1.1(c)(viii)": ["II-1.1(a)"],
    "G-20.4.1(q)": [],
    "T-6.1.1": [],
    "G-20.2(q)": [],
    "G-20.4.1(e)": ["I-23.4(b)"],
    "G-20.1(g)": ["I-23.1(g)"],
    "G-20.4.1(n)": ["I-23.4(s)"],
    "G-4(c)": ["I-4(c)"],
    "G-20.4.1(ab)": [],
    "T-6.1.2.3": [],
    "G-20.4.1(w)": ["I-23.4(e)", "I-23.4(h)"],
    "G-9.1(a)": [],
    "T-6.1.3": [],
    "G-20.4.1(x)": ["I-23.4(e)"],
    "G-20.4.1(z)": ["I-23.4(e)"],
    "G-9.1(b)": ["Art.61(1)"],
    "G-9.3": [],
    "T-6.1.2.4": [],
    "G-20.4.1(u)": [],
    "G-20.2(k)": ["I-23.2(k)"],
    "G-20.4.1(k)": ["I-23.4(a)"],
    "G-20.4.1(ae)": ["I-23.4(y)"],
    "T-0": ["II-0"],
    "T-4(a)": ["II-4(a)"],
    "T-4(d)": ["II-4(d)"],
    "T-6.5(b)": ["II-6.2(b)"],
    "T-6.2(a)": ["II-6.1(c)"],
    "T-6.2(b)": ["II-6.1(c)"],
    "PE-1.2.1": [],
    "PE-1.2.3": ["Art.61(1)"],
    "PE-1.3.2": ["XIV-A.4"],
    "PE-2.3.2": [],
    "PE-B.5.2": ["XIV-B.6.1"],
    "PE-B.8": ["II-6.1(d)"],
    "PM-1(b)-x": ["III-1.1(b)"],
    "PM-2(a)": ["Art.85"],
    "PM-2(b)": ["Art.86"],
    "G-4(a)": ["I-4(a)"],
    "G-10.1": ["I-10.1"],
    "G-10.2": ["I-10.2"],
    "G-10.3": ["I-10.4.1"],
    "G-10.4": ["I-10.5"],
    "G-11.1": ["I-11.1"],
    "G-11.4": ["I-11.6"],
    "G-11.5": ["I-11.7"],
    "T-3.2(a)": ["II-3(b)"],
    "T-3.2(b)": ["II-3(c)"],
  },
  /**
   * IVDR → FDA (draft, RA review pending). [] is a reviewed "no US
   * equivalent": a finding resting only on such rows is EU-only. A list
   * may hold the IVD row (809.10) and the device row (801); only the rows
   * that fit the dossier's device type are cited (plan 2, P22).
   */
  us: {
    // Identity and names
    "T-1.1(a)": ["807.92(a)(2)", "809.10(b)(1)"],
    "G-20.2(a)": ["809.10(a)(1)", "801.1"],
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
    "G-20.4.1(c)": ["809.10(b)(2)", "IFU-3881", "801.109(c)"],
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
    "G-20.1(g)": ["809.10(b)(5)(ii)", "801.109(c)"],
    "G-20.4.1(n)": ["809.10(b)(5)(ii)", "809.10(b)(10)", "801.109(c)"],
    "G-4(c)": ["809.10(b)(5)(ii)", "801.109(c)"],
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
    "G-20.2(k)": ["809.10(a)(5)", "801.5"],
    "G-20.4.1(k)": ["809.10(b)(5)(iv)", "801.5"],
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
export function crosswalkRefs(refs: readonly string[], framework: Exclude<Framework, "ivdr">, product: "ivd" | "md" = "ivd"): string[] {
  const table = CROSSWALK[framework];
  if (!table) return [];
  const out = new Set<string>();
  for (const ref of refs) {
    if (parseCatalogueRef(ref).framework !== "ivdr") continue;
    const row = resolveCatalogueRef(ref);
    for (const id of (row && table[row.id]) ?? table[parseCatalogueRef(ref).id] ?? []) {
      const target = getCatalogueRow(formatCatalogueRef(framework, id));
      if (target && !rowFitsProduct(target, product)) continue;
      out.add(formatCatalogueRef(framework, id));
    }
  }
  return [...out];
}
