import catalogueJson from "@/lib/dossier/catalogue/ivdr-catalogue-v1.json";
import {
  evaluateRowApplicability,
  type RowApplicabilityResult,
} from "@/lib/dossier/catalogue/applicability";
import { slotsForCatalogueText } from "@/lib/dossier/catalogue/catalogue-slot-map";
import type {
  CatalogueFile,
  CatalogueRow,
} from "@/lib/dossier/catalogue/catalogue-types";
import type { ApplicabilityScope } from "@/lib/dossier/catalogue/scope-flags";
import { MDR_CATALOGUE_ROWS, MDR_CATALOGUE_STATUS, MDR_CATALOGUE_VERSION } from "@/lib/dossier/catalogue/mdr-catalogue-v1";
import { US_CATALOGUE_ROWS, US_CATALOGUE_STATUS, US_CATALOGUE_VERSION } from "@/lib/dossier/catalogue/us-catalogue-v1";
import { FRAMEWORKS, type Framework } from "@/lib/dossier/frameworks";

const CATALOGUE = catalogueJson as CatalogueFile;

/** Stamped on every snapshot; bump by re-importing the sheet in a PR. */
export const CATALOGUE_VERSION = CATALOGUE.version;

export type MappedCatalogueRow = CatalogueRow & { slots: string[]; framework: Framework };

export const IVDR_CATALOGUE: readonly MappedCatalogueRow[] = CATALOGUE.rows.map(
  (row) => ({ ...row, slots: slotsForCatalogueText(row.expectedDocument), framework: "ivdr" as const })
);

type FrameworkCatalogue = { version: string; status: string; rows: readonly MappedCatalogueRow[] };

/** One requirement catalogue per framework (plan 2). Rows never join across frameworks by section number. */
const CATALOGUES: Partial<Record<Framework, FrameworkCatalogue>> = {
  ivdr: { version: CATALOGUE.version, status: CATALOGUE.status, rows: IVDR_CATALOGUE },
  mdr: {
    version: MDR_CATALOGUE_VERSION,
    status: MDR_CATALOGUE_STATUS,
    rows: MDR_CATALOGUE_ROWS.map((row) => ({ ...row, framework: "mdr" as const })),
  },
  us: {
    version: US_CATALOGUE_VERSION,
    status: US_CATALOGUE_STATUS,
    rows: US_CATALOGUE_ROWS.map((row) => ({ ...row, framework: "us" as const })),
  },
};

const ROWS_BY_FRAMEWORK = new Map(
  Object.entries(CATALOGUES).map(([framework, catalogue]) => [framework as Framework, new Map(catalogue!.rows.map((row) => [row.id, row]))])
);

/**
 * Requirement references as findings store them: "G-20.4.1(c)" (IVDR, as
 * before plan 2) or "<framework>:<id>" ("us:809.10(b)(5)").
 */
export function parseCatalogueRef(ref: string): { framework: Framework; id: string } {
  const match = /^([a-z]+):(.+)$/.exec(ref.trim());
  if (match && (FRAMEWORKS as readonly string[]).includes(match[1]!)) return { framework: match[1] as Framework, id: match[2]! };
  return { framework: "ivdr", id: ref.trim() };
}

export function formatCatalogueRef(framework: Framework, id: string): string {
  return framework === "ivdr" ? id : `${framework}:${id}`;
}

export function catalogueFor(framework: Framework): FrameworkCatalogue | undefined {
  return CATALOGUES[framework];
}

/** Catalogue versions for the frameworks a snapshot was checked against. */
export function catalogueVersionFor(frameworks: readonly Framework[]): string {
  const versions = frameworks.map((f) => CATALOGUES[f]?.version).filter((v): v is string => Boolean(v));
  return versions.length ? versions.join(" + ") : CATALOGUE_VERSION;
}

export function getCatalogueRow(ref: string): MappedCatalogueRow | undefined {
  const { framework, id } = parseCatalogueRef(ref);
  return ROWS_BY_FRAMEWORK.get(framework)?.get(id);
}

/**
 * Resolves a requirement reference as written in findings or the answer key
 * ("G-20.4.1(c)(vii)", "PM-1(b)-x (Annex III 1(b))", "G-20.4.1(x), (z)") to
 * the most specific catalogue row: exact ID first, then parent IDs with
 * trailing "(…)" / "-x" groups removed, then (for a section heading such as
 * "G-20.2" that has only child rows) its first child.
 */
export function resolveCatalogueRef(ref: string): MappedCatalogueRow | undefined {
  const parsed = parseCatalogueRef(ref);
  const rows = ROWS_BY_FRAMEWORK.get(parsed.framework);
  if (!rows) return undefined;
  const written = parsed.id.split(/[\s,]/)[0] ?? "";
  let id = written;
  while (id) {
    const row = rows.get(id);
    if (row) return row;
    const parent = id.replace(/(\([^()]*\)|-[a-z]+)$/i, "");
    if (parent === id) break;
    id = parent;
  }
  if (!written) return undefined;
  return [...rows.values()].find((row) => row.id.startsWith(`${written}(`));
}

/** Whether a row holds for the device type: "IVD …" / "MD …" rows hold for one type only (plan 2, P22). */
export function rowFitsProduct(row: Pick<CatalogueRow, "applicability">, product: "ivd" | "md" = "ivd"): boolean {
  const typed = /^(IVD|MD)\b/i.exec(row.applicability.trim())?.[1]?.toUpperCase();
  return !typed || (typed === "IVD") === (product === "ivd");
}

/** Rows that expect a document in this slot, in every framework given (IVDR by default), for the device type. */
export function catalogueRowsForSlot(slotKey: string, frameworks: readonly Framework[] = ["ivdr"], product: "ivd" | "md" = "ivd"): MappedCatalogueRow[] {
  return frameworks.flatMap((f) => CATALOGUES[f]?.rows.filter((row) => row.slots.includes(slotKey) && rowFitsProduct(row, product)) ?? []);
}

export type ApplicableCatalogueRow = MappedCatalogueRow & {
  applicability: string;
  applicabilityResult: RowApplicabilityResult;
};

/** Every row of the scope's frameworks with its applicability (inapplicable rows included). */
export function catalogueWithApplicability(
  scope: ApplicabilityScope,
  frameworks: readonly Framework[] = ["ivdr"]
): ApplicableCatalogueRow[] {
  return frameworks.flatMap((f) =>
    (CATALOGUES[f]?.rows ?? []).map((row) => ({
      ...row,
      applicabilityResult: evaluateRowApplicability(row.applicability, scope),
    }))
  );
}

export const CATALOGUE_CLASS_APPLICABILITY = CATALOGUE.classApplicability;
export const CATALOGUE_TAGS = CATALOGUE.tags;
export const CATALOGUE_STATUS = CATALOGUE.status;
