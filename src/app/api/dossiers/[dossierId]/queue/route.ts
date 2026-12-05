import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth/session";
import { requireDossierAccess } from "@/lib/dossier/server/dossiers";
import { applyQueueAction, loadDossierQueue, queueActionSchema } from "@/lib/dossier/server/queue";
import { dossiersDisabledResponse, jsonError } from "@/lib/dossier/server/route-helpers";

export const runtime = "nodejs";

type Params = { params: Promise<{ dossierId: string }> };

export async function GET(_req: Request, { params }: Params) {
  const disabled = dossiersDisabledResponse();
  if (disabled) return disabled;
  const { dossierId } = await params;
  const access = await requireDossierAccess(dossierId, await getCurrentUser());
  if (!access.ok) return jsonError(access.status, access.error);
  return NextResponse.json(await loadDossierQueue(access.dossier));
}

/** One queue decision; responds with the refreshed queue. */
export async function POST(req: Request, { params }: Params) {
  const disabled = dossiersDisabledResponse();
  if (disabled) return disabled;
  const { dossierId } = await params;
  const access = await requireDossierAccess(dossierId, await getCurrentUser(), "edit");
  if (!access.ok) return jsonError(access.status, access.error);
  const parsed = queueActionSchema.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) return jsonError(400, "Invalid queue action");
  const result = await applyQueueAction({ user: access.user, dossier: access.dossier, action: parsed.data });
  if (!result.ok) return jsonError(result.status, result.error);
  const fresh = await requireDossierAccess(dossierId, access.user);
  return NextResponse.json(fresh.ok ? await loadDossierQueue(fresh.dossier) : {});
}
