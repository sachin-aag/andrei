/**
 * Crosswalk coverage (plan 2, P4): every IVDR requirement a shared check
 * cites on the IVD mock dossier, and whether it maps into each other
 * framework. Usage: pnpm exec tsx scripts/dossier/crosswalk-coverage.ts
 */
import fs from "node:fs";
import path from "node:path";
import { resolveCatalogueRef } from "@/lib/dossier/catalogue";
import { getCheck } from "@/lib/dossier/catalogue/checks";
import { CROSSWALK } from "@/lib/dossier/catalogue/crosswalk";
import { MOCK_DOSSIER_DIR } from "@/lib/dossier/eval/mock-dossier";
import { FRAMEWORKS, type Framework } from "@/lib/dossier/frameworks";

type Golden = { findings: { checkId: string; catalogueRefs: string[] }[] };

export function crosswalkCoverage(): Record<string, { used: string[]; unmapped: string[] }> {
  const golden = JSON.parse(fs.readFileSync(path.join(MOCK_DOSSIER_DIR, "golden-v1.json"), "utf8")) as Golden;
  const out: Record<string, { used: string[]; unmapped: string[] }> = {};
  for (const framework of FRAMEWORKS.filter((f): f is Exclude<Framework, "ivdr"> => f !== "ivdr")) {
    const used = new Set<string>();
    for (const finding of golden.findings) {
      if (!getCheck(finding.checkId)?.frameworks.includes(framework)) continue;
      for (const ref of finding.catalogueRefs) used.add(resolveCatalogueRef(ref)?.id ?? ref);
    }
    // A row mapped to [] is a reviewed "no equivalent"; only a missing row is unmapped.
    const table = CROSSWALK[framework] ?? {};
    const unmapped = [...used].filter((id) => !(id in table)).sort();
    out[framework] = { used: [...used].sort(), unmapped };
  }
  return out;
}

if (process.argv[1]?.endsWith("crosswalk-coverage.ts")) {
  for (const [framework, { used, unmapped }] of Object.entries(crosswalkCoverage())) {
    console.log(`${framework}: ${used.length - unmapped.length}/${used.length} IVDR refs mapped${unmapped.length ? `; unmapped: ${unmapped.join(", ")}` : ""}`);
  }
}
