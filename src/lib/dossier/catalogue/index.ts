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

const CATALOGUE = catalogueJson as CatalogueFile;

/** Stamped on every snapshot; bump by re-importing the sheet in a PR. */
export const CATALOGUE_VERSION = CATALOGUE.version;

export type MappedCatalogueRow = CatalogueRow & { slots: string[] };

export const IVDR_CATALOGUE: readonly MappedCatalogueRow[] = CATALOGUE.rows.map(
  (row) => ({ ...row, slots: slotsForCatalogueText(row.expectedDocument) })
);

const ROW_BY_ID = new Map(IVDR_CATALOGUE.map((row) => [row.id, row]));

export function getCatalogueRow(id: string): MappedCatalogueRow | undefined {
  return ROW_BY_ID.get(id);
}

/**
 * Resolves a requirement reference as written in findings or the answer key
 * ("G-20.4.1(c)(vii)", "PM-1(b)-x (Annex III 1(b))", "G-20.4.1(x), (z)") to
 * the most specific catalogue row: exact ID first, then parent IDs with
 * trailing "(…)" / "-x" groups removed, then (for a section heading such as
 * "G-20.2" that has only child rows) its first child.
 */
export function resolveCatalogueRef(ref: string): MappedCatalogueRow | undefined {
  const written = ref.trim().split(/[\s,]/)[0] ?? "";
  let id = written;
  while (id) {
    const row = ROW_BY_ID.get(id);
    if (row) return row;
    const parent = id.replace(/(\([^()]*\)|-[a-z]+)$/i, "");
    if (parent === id) break;
    id = parent;
  }
  if (!written) return undefined;
  return IVDR_CATALOGUE.find((row) => row.id.startsWith(`${written}(`));
}

export function catalogueRowsForSlot(slotKey: string): MappedCatalogueRow[] {
  return IVDR_CATALOGUE.filter((row) => row.slots.includes(slotKey));
}

export type ApplicableCatalogueRow = MappedCatalogueRow & {
  applicability: string;
  applicabilityResult: RowApplicabilityResult;
};

/** Every row with its applicability for this scope (inapplicable rows included). */
export function catalogueWithApplicability(
  scope: ApplicabilityScope
): ApplicableCatalogueRow[] {
  return IVDR_CATALOGUE.map((row) => ({
    ...row,
    applicabilityResult: evaluateRowApplicability(row.applicability, scope),
  }));
}

export const CATALOGUE_CLASS_APPLICABILITY = CATALOGUE.classApplicability;
export const CATALOGUE_TAGS = CATALOGUE.tags;
export const CATALOGUE_STATUS = CATALOGUE.status;
