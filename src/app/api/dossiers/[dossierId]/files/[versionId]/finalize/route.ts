import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth/session";
import { requireDossierAccess } from "@/lib/dossier/server/dossiers";
import { finalizeDossierFile } from "@/lib/dossier/server/files";
import { dossiersDisabledResponse, jsonError } from "@/lib/dossier/server/route-helpers";

export const runtime = "nodejs";
/** Inline ingest (preview) can run extract + embed after the response. */
export const maxDuration = 300;

export async function POST(
  _req: Request,
  { params }: { params: Promise<{ dossierId: string; versionId: string }> }
) {
  const disabled = dossiersDisabledResponse();
  if (disabled) return disabled;
  const { dossierId, versionId } = await params;
  const access = await requireDossierAccess(dossierId, await getCurrentUser(), "edit");
  if (!access.ok) return jsonError(access.status, access.error);

  const result = await finalizeDossierFile({ user: access.user, dossier: access.dossier, versionId });
  if (!result.ok) return jsonError(result.status, result.error);
  return NextResponse.json(result);
}
