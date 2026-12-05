import { getCurrentUser } from "@/lib/auth/session";
import { auditActorFromUser, recordAuditEvent } from "@/lib/audit";
import { snapshotName } from "@/lib/dossier/dto";
import { buildDossierPdf } from "@/lib/dossier/export/pdf";
import { buildDossierXlsx } from "@/lib/dossier/export/xlsx";
import { requireDossierAccess } from "@/lib/dossier/server/dossiers";
import { loadDossierReport } from "@/lib/dossier/server/report";
import { dossiersDisabledResponse, jsonError } from "@/lib/dossier/server/route-helpers";

export const runtime = "nodejs";

const CONTENT_TYPES = {
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  pdf: "application/pdf",
} as const;

/** Gap report for a snapshot (latest by default): ?format=xlsx|pdf&snapshot=<id>. */
export async function GET(req: Request, { params }: { params: Promise<{ dossierId: string }> }) {
  const disabled = dossiersDisabledResponse();
  if (disabled) return disabled;
  const { dossierId } = await params;
  const user = await getCurrentUser();
  const access = await requireDossierAccess(dossierId, user);
  if (!access.ok) return jsonError(access.status, access.error);
  const url = new URL(req.url);
  const format = url.searchParams.get("format");
  if (format !== "xlsx" && format !== "pdf") return jsonError(400, "format must be xlsx or pdf");
  const report = await loadDossierReport(access.dossier, url.searchParams.get("snapshot") ?? undefined);
  if (!report) return jsonError(404, "Run the checks first: there is no snapshot to report on.");
  const { buffer, filename } = format === "xlsx" ? await buildDossierXlsx(report) : await buildDossierPdf(report);
  await recordAuditEvent({
    actor: auditActorFromUser(access.user),
    action: "dossier_report_exported",
    entityType: "dossier",
    entityId: dossierId,
    summary: `Gap report for ${snapshotName(report.snapshot)} exported as ${format.toUpperCase()}`,
    metadata: { snapshotId: report.snapshot.id, format },
  });
  return new Response(new Uint8Array(buffer), {
    headers: {
      "Content-Type": CONTENT_TYPES[format],
      "Content-Disposition": `attachment; filename="${filename}"`,
      "Cache-Control": "no-store",
    },
  });
}
