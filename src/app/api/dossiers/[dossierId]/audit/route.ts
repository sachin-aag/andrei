import { and, asc, eq } from "drizzle-orm";
import { db } from "@/db";
import { auditEvents } from "@/db/schema";
import { getCurrentUser } from "@/lib/auth/session";
import { auditEventsToCsv } from "@/lib/audit/audit-csv";
import { requireDossierAccess } from "@/lib/dossier/server/dossiers";
import { dossiersDisabledResponse, jsonError } from "@/lib/dossier/server/route-helpers";

export const runtime = "nodejs";

/** Audit trail of one dossier (uploads, scope, classification, snapshots, reviews, attestations, exports) as CSV. */
export async function GET(_req: Request, { params }: { params: Promise<{ dossierId: string }> }) {
  const disabled = dossiersDisabledResponse();
  if (disabled) return disabled;
  const { dossierId } = await params;
  const access = await requireDossierAccess(dossierId, await getCurrentUser());
  if (!access.ok) return jsonError(access.status, access.error);
  const events = await db
    .select()
    .from(auditEvents)
    .where(and(eq(auditEvents.entityType, "dossier"), eq(auditEvents.entityId, dossierId)))
    .orderBy(asc(auditEvents.seq));
  const name = access.dossier.name.replace(/[^\w.-]+/g, "_").slice(0, 60);
  return new Response(auditEventsToCsv(events), {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${name}_audit_trail.csv"`,
      "Cache-Control": "no-store",
    },
  });
}
