import type { VaultIngestHolderMetadata } from "@/lib/reports/vault-ingest-holder";

/**
 * Each dossier anchors ingest on one hidden report, like the vault's
 * per-user holder. The metadata keeps `vaultIngestHolder: true` so every
 * existing "hide holder reports" filter (dashboards, report lists) also
 * hides dossier holders; `dossierId` tells them apart.
 */

export const DOSSIER_HOLDER_DOCUMENT_NO_PREFIX = "__dossier_ingest__:";

export type DossierIngestHolderMetadata = VaultIngestHolderMetadata & {
  dossierIngestHolder: true;
  dossierId: string;
};

export function dossierHolderDocumentNo(dossierId: string): string {
  return `${DOSSIER_HOLDER_DOCUMENT_NO_PREFIX}${dossierId}`;
}

export function dossierHolderMetadata(dossierId: string): DossierIngestHolderMetadata {
  return { vaultIngestHolder: true, dossierIngestHolder: true, dossierId };
}
