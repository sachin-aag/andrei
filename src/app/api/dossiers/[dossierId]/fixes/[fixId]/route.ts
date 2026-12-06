import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth/session";
import { requireDossierAccess } from "@/lib/dossier/server/dossiers";
import { dossiersDisabledResponse, jsonError } from "@/lib/dossier/server/route-helpers";
import { removeStagedFix } from "@/lib/dossier/server/staged-fixes";

export const runtime = "nodejs";

/** Remove one applied fix from a working copy (from the Viewer). */
export async function DELETE(_req: Request, { params }: { params: Promise<{ dossierId: string; fixId: string }> }) {
  const disabled = dossiersDisabledResponse();
  if (disabled) return disabled;
  const { dossierId, fixId } = await params;
  const access = await requireDossierAccess(dossierId, await getCurrentUser(), "edit");
  if (!access.ok) return jsonError(access.status, access.error);
  if (!(await removeStagedFix(access.user, access.dossier, fixId))) return jsonError(404, "Fix not found");
  return NextResponse.json({ ok: true });
}
