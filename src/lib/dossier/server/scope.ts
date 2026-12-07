import { and, eq, isNull, or } from "drizzle-orm";
import { db } from "@/db";
import { dossierDocuments, dossierDocumentVersions, dossiers, type DossierRow } from "@/db/schema";
import { auditActorFromUser, recordAuditEvent } from "@/lib/audit";
import type { WorkspaceUser } from "@/lib/auth/workspace-user";
import {
  missingRequiredScopeFields,
  parseStoredScope,
  type DossierScope,
} from "@/lib/dossier/scope";
import {
  extractScopeCandidates,
  mergeScopeCandidates,
  type ScopeSuggestions,
} from "@/lib/dossier/scope-extract";
import { loadVersionText } from "@/lib/dossier/server/version-text";

export type SaveScopeResult =
  | { ok: true; scope: DossierScope; confirmedAt: string | null }
  | { ok: false; status: 400; error: string; missing?: string[] };

/**
 * Saves the scope form. Confirming needs the core identity fields; any
 * later edit that changes a value clears the confirmation, so the report
 * never runs on reference values nobody signed off.
 */
export async function saveDossierScope(input: {
  user: WorkspaceUser;
  dossier: DossierRow;
  scope: DossierScope;
  confirm: boolean;
}): Promise<SaveScopeResult> {
  const { user, dossier, scope, confirm } = input;

  if (confirm) {
    const missing = missingRequiredScopeFields(scope);
    if (missing.length > 0) {
      return { ok: false, status: 400, error: `Fill in ${missing.join(", ")} before confirming`, missing };
    }
  }

  // Compare against the row as it is now, under a lock: a draft save that was
  // already on its way when the user clicked Confirm (or a leave-beacon) can
  // land after the confirmation. It carries the same values, so it must not
  // clear it. Comparing against the dossier loaded at request start did.
  const outcome = await db.transaction(async (tx) => {
    const [row] = await tx
      .select({ scope: dossiers.scope, confirmedAt: dossiers.scopeConfirmedAt, confirmedBy: dossiers.scopeConfirmedBy })
      .from(dossiers)
      .where(eq(dossiers.id, dossier.id))
      .for("update");
    const previous = parseStoredScope(row?.scope ?? dossier.scope);
    const changed = JSON.stringify(previous) !== JSON.stringify(scope);
    const keepConfirmation = !changed && row?.confirmedAt != null;
    const confirmedAt = confirm ? new Date() : keepConfirmation ? row!.confirmedAt : null;
    const confirmedBy = confirm ? user.id : keepConfirmation ? row!.confirmedBy : null;
    await tx
      .update(dossiers)
      .set({ scope, scopeConfirmedAt: confirmedAt, scopeConfirmedBy: confirmedBy, updatedAt: new Date() })
      .where(eq(dossiers.id, dossier.id));
    return { previous, changed, confirmedAt };
  });

  if (outcome.changed || confirm) {
    await recordAuditEvent({
      actor: auditActorFromUser(user),
      action: "dossier_scope_updated",
      entityType: "dossier",
      entityId: dossier.id,
      summary: confirm ? "Dossier scope confirmed" : "Dossier scope saved",
      oldValue: outcome.previous,
      newValue: scope,
      metadata: { confirmed: confirm },
    });
  }
  // The slot set depends on the device type: files sorted while the dossier
  // was an IVD must be re-sorted against the MDR slots (and back), without
  // waiting for someone to press Re-run sorting.
  if (outcome.previous.product !== scope.product) {
    const { classifyDossier } = await import("@/lib/dossier/server/classify");
    await classifyDossier({ user, dossier: { ...dossier, scope } });
  }
  return { ok: true, scope, confirmedAt: outcome.confirmedAt?.toISOString() ?? null };
}

/** Filename hints, strongest first: identity documents carry the scope fields. */
const PREFILL_PRIORITY: { pattern: RegExp; rank: number }[] = [
  { pattern: /device[\s_-]*description|specification/i, rank: 0 },
  { pattern: /certificate/i, rank: 1 },
  { pattern: /declaration[\s_-]*of[\s_-]*conformity|\bdoc\b|_doc_|eu[\s_-]*doc/i, rank: 2 },
  { pattern: /\bssp\b|_ssp|summary[\s_-]*of[\s_-]*safety/i, rank: 3 },
  { pattern: /label/i, rank: 4 },
  // US: the 510(k) summary, Form 3881 and the cover letter carry the FDA identifiers.
  { pattern: /510[\s_-]*\(?k\)?|form[\s_-]*3881|indications[\s_-]*for[\s_-]*use|cover[\s_-]*letter|estar/i, rank: 5 },
];
const MAX_PREFILL_FILES = 15;

function prefillRank(filename: string): number {
  return PREFILL_PRIORITY.find((entry) => entry.pattern.test(filename))?.rank ?? 99;
}

/** Scope suggestions from the files already uploaded (optional pre-fill). */
export async function prefillDossierScope(dossierId: string): Promise<{
  suggestions: ScopeSuggestions;
  scannedFiles: string[];
}> {
  const versions = await db
    .select({
      id: dossierDocumentVersions.id,
      filename: dossierDocumentVersions.filename,
      assetId: dossierDocumentVersions.assetId,
      mimeType: dossierDocumentVersions.mimeType,
      sha256: dossierDocumentVersions.sha256,
    })
    .from(dossierDocumentVersions)
    .leftJoin(dossierDocuments, eq(dossierDocuments.id, dossierDocumentVersions.documentId))
    .where(
      and(
        eq(dossierDocumentVersions.dossierId, dossierId),
        eq(dossierDocumentVersions.readState, "ok"),
        isNull(dossierDocumentVersions.deletedAt),
        // Current revisions only: a superseded v1 must not vote or show up as "Also seen".
        or(isNull(dossierDocumentVersions.documentId), eq(dossierDocuments.currentVersionId, dossierDocumentVersions.id))
      )
    );

  const candidates = versions
    .filter((version) => prefillRank(version.filename) < 99)
    .sort((a, b) => prefillRank(a.filename) - prefillRank(b.filename) || a.filename.localeCompare(b.filename))
    .slice(0, MAX_PREFILL_FILES);

  const perDocument = [];
  for (const version of candidates) {
    const text = await loadVersionText(version);
    if (!text.body) continue;
    perDocument.push({
      versionId: version.id,
      filename: version.filename,
      candidates: extractScopeCandidates(`${text.body}\n${text.headers}`),
    });
  }
  return {
    suggestions: mergeScopeCandidates(perDocument),
    scannedFiles: perDocument.map((doc) => doc.filename),
  };
}
