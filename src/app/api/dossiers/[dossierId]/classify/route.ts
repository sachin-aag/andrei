import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth/session";
import { classifyDossier } from "@/lib/dossier/server/classify";
import { requireDossierAccess } from "@/lib/dossier/server/dossiers";
import { dossiersDisabledResponse, jsonError } from "@/lib/dossier/server/route-helpers";

export const runtime = "nodejs";
export const maxDuration = 120;

/** Re-run rule classification over every readable file (human decisions are kept). */
export async function POST(_req: Request, { params }: { params: Promise<{ dossierId: string }> }) {
  const disabled = dossiersDisabledResponse();
  if (disabled) return disabled;
  const { dossierId } = await params;
  const access = await requireDossierAccess(dossierId, await getCurrentUser(), "edit");
  if (!access.ok) return jsonError(access.status, access.error);
  const summary = await classifyDossier({ user: access.user, dossier: access.dossier });
  return NextResponse.json({ summary });
}
