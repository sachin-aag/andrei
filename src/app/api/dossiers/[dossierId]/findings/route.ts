import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth/session";
import { requireDossierAccess } from "@/lib/dossier/server/dossiers";
import { loadDossierFindings } from "@/lib/dossier/server/findings";
import { dossiersDisabledResponse, jsonError } from "@/lib/dossier/server/route-helpers";

export const runtime = "nodejs";

export async function GET(req: Request, { params }: { params: Promise<{ dossierId: string }> }) {
  const disabled = dossiersDisabledResponse();
  if (disabled) return disabled;
  const { dossierId } = await params;
  const access = await requireDossierAccess(dossierId, await getCurrentUser());
  if (!access.ok) return jsonError(access.status, access.error);
  const snapshotId = new URL(req.url).searchParams.get("snapshot") ?? undefined;
  return NextResponse.json(await loadDossierFindings(access.dossier, snapshotId));
}
