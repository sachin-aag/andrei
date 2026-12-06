import { eq } from "drizzle-orm";
import { db } from "@/db";
import { dossierDocumentVersions, type DossierRow } from "@/db/schema";
import { activeFrameworks } from "@/lib/dossier/frameworks";
import { applicabilityScopeOf, parseStoredScope, type DossierScope } from "@/lib/dossier/scope";
import type {
  DossierAttestationDto,
  DossierCheckSummaryDto,
  DossierFindingDto,
  DossierSlotStateDto,
  DossierSnapshotDto,
} from "@/lib/dossier/dto";
import { parseGsprRows } from "@/lib/dossier/engine/extract/gspr";
import { buildMatrix, type DossierMatrix } from "@/lib/dossier/matrix";
import { computeReadiness, type ReadinessArea } from "@/lib/dossier/readiness";
import { loadAttestations } from "@/lib/dossier/server/attestations";
import { loadDossierFindings } from "@/lib/dossier/server/findings";
import { loadDossierQueue } from "@/lib/dossier/server/queue";
import { loadSnapshotDiff, snapshotVersions, type SnapshotDiffView } from "@/lib/dossier/server/snapshot-diff";
import { loadVersionText } from "@/lib/dossier/server/version-text";
import type { DiffVersion } from "@/lib/dossier/snapshot-diff";

export type GsprExportRow = {
  key: string;
  label: string;
  applies: string;
  evidence: string;
  justification: string;
  findings: string[];
};

export type DossierReportData = {
  dossier: { id: string; name: string };
  scope: DossierScope;
  scopeConfirmed: boolean;
  snapshot: DossierSnapshotDto;
  isLatest: boolean;
  findings: DossierFindingDto[];
  checks: DossierCheckSummaryDto[];
  slots: DossierSlotStateDto[];
  readiness: ReadinessArea[];
  documents: DiffVersion[];
  diff: SnapshotDiffView;
  attestations: DossierAttestationDto[];
  gspr: { docNumber: string | null; rows: GsprExportRow[] } | null;
};

/** Doc number → slots, for the current documents of a snapshot. */
function docSlotMap(documents: DiffVersion[]): Map<string, string[]> {
  return new Map(documents.filter((d) => d.docNumber).map((d) => [d.docNumber!, d.slots]));
}

/** Everything the overview, matrix and exports show for one snapshot (latest complete by default). */
export async function loadDossierReport(
  dossier: DossierRow,
  snapshotId?: string,
  options: { gspr?: boolean } = {}
): Promise<DossierReportData | null> {
  const findingsView = await loadDossierFindings(dossier, snapshotId);
  const snapshot = findingsView.snapshot;
  if (!snapshot || snapshot.status !== "complete") return null;
  const [queue, documents, diff, attestations] = await Promise.all([
    loadDossierQueue(dossier),
    snapshotVersions(snapshot.versionIds),
    loadSnapshotDiff(dossier, { to: snapshot.id }),
    loadAttestations(snapshot.id),
  ]);
  const readiness = computeReadiness(
    queue.slots,
    findingsView.findings.map((f) => ({ checkId: f.checkId, subjectKey: f.subjectKey, severity: f.severity, state: f.state, docNumbers: f.docNumbers })),
    docSlotMap(documents)
  );
  return {
    dossier: { id: dossier.id, name: dossier.name },
    scope: parseStoredScope(snapshot.scope),
    scopeConfirmed: dossier.scopeConfirmedAt != null,
    snapshot,
    isLatest: snapshot.id === findingsView.latestSnapshotId,
    findings: findingsView.findings,
    checks: findingsView.checks,
    slots: queue.slots,
    readiness,
    documents,
    diff,
    attestations,
    gspr: options.gspr === false ? null : await loadGsprRows(documents, findingsView.findings),
  };
}

/** The GSPR checklist of the snapshot, row by row, with the C-13 findings on each row. */
async function loadGsprRows(documents: DiffVersion[], findings: DossierFindingDto[]): Promise<DossierReportData["gspr"]> {
  const doc = documents.find((d) => d.slots.includes("gspr_checklist"));
  if (!doc) return null;
  const [version] = await db
    .select({ assetId: dossierDocumentVersions.assetId, mimeType: dossierDocumentVersions.mimeType, sha256: dossierDocumentVersions.sha256 })
    .from(dossierDocumentVersions)
    .where(eq(dossierDocumentVersions.id, doc.versionId))
    .limit(1);
  if (!version) return null;
  const text = await loadVersionText(version);
  const rows = parseGsprRows({
    versionId: doc.versionId,
    docNumber: doc.docNumber,
    title: doc.title,
    filename: doc.filename,
    revision: doc.revision,
    issueDate: null,
    slots: doc.slots,
    text,
  });
  const c13 = findings.filter((f) => f.checkId === "C-13" && f.state !== "rejected");
  return {
    docNumber: doc.docNumber,
    rows: rows.map((row) => ({
      key: row.key,
      label: row.id,
      applies: row.applies === "yes" ? "Yes" : row.applies === "no" ? "N/A" : "Partly",
      evidence: row.evidence,
      justification: row.justification,
      findings: c13.filter((f) => f.subjectKey === `row:${row.key}` || f.subjectKey?.startsWith(`row:${row.key}:`)).map((f) => f.title),
    })),
  };
}

/** Matrix for a snapshot's documents and findings. */
export async function loadDossierMatrix(dossier: DossierRow, snapshotId?: string): Promise<{ snapshot: DossierSnapshotDto; matrix: DossierMatrix } | null> {
  const findingsView = await loadDossierFindings(dossier, snapshotId);
  const snapshot = findingsView.snapshot;
  if (!snapshot || snapshot.status !== "complete") return null;
  const versions = await snapshotVersions(snapshot.versionIds);
  const documents = versions
    .filter((v) => v.slots.length > 0)
    .sort((a, b) => (a.docNumber ?? a.filename).localeCompare(b.docNumber ?? b.filename, undefined, { numeric: true }))
    .map((v) => ({ key: v.versionId, docNumber: v.docNumber, title: v.title, slots: v.slots }));
  const storedScope = parseStoredScope(snapshot.scope);
  const scope = applicabilityScopeOf(storedScope);
  return {
    snapshot,
    matrix: buildMatrix(
      scope,
      activeFrameworks(storedScope),
      documents,
      findingsView.findings.map((f) => ({
        id: f.id,
        checkId: f.checkId,
        title: f.title,
        severity: f.severity,
        state: f.state,
        docNumbers: f.docNumbers,
        catalogueRefs: f.catalogueRefs.map((r) => r.ref),
      }))
    ),
  };
}
