import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth/session";
import { requireDossierAccess } from "@/lib/dossier/server/dossiers";
import { loadDossierFindings, reviewActionSchema, reviewFinding } from "@/lib/dossier/server/findings";
import { dossiersDisabledResponse, jsonError } from "@/lib/dossier/server/route-helpers";

export const runtime = "nodejs";

/** Confirm / reject / accept risk / reopen a finding; responds with the refreshed findings view. */
export async function POST(req: Request, { params }: { params: Promise<{ dossierId: string; findingId: string }> }) {
  const disabled = dossiersDisabledResponse();
  if (disabled) return disabled;
  const { dossierId, findingId } = await params;
  const access = await requireDossierAccess(dossierId, await getCurrentUser(), "edit");
  if (!access.ok) return jsonError(access.status, access.error);
  const parsed = reviewActionSchema.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) return jsonError(400, parsed.error.issues[0]?.message ?? "Invalid review");
  const result = await reviewFinding({ user: access.user, dossier: access.dossier, findingId, action: parsed.data });
  if (!result.ok) return jsonError(result.status, result.error);
  const snapshotId = new URL(req.url).searchParams.get("snapshot") ?? undefined;
  return NextResponse.json(await loadDossierFindings(access.dossier, snapshotId));
}
