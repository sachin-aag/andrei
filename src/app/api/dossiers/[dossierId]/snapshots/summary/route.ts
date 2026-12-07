import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth/session";
import { summarizeSnapshotDiff } from "@/lib/dossier/server/diff-summary";
import { requireDossierAccess } from "@/lib/dossier/server/dossiers";
import { dossiersDisabledResponse, jsonError } from "@/lib/dossier/server/route-helpers";

export const runtime = "nodejs";
export const maxDuration = 60;

type Params = { params: Promise<{ dossierId: string }> };

/** Plain-language summary of the change between two snapshots (?from=&to=, default the latest two). */
export async function GET(req: Request, { params }: Params) {
  const disabled = dossiersDisabledResponse();
  if (disabled) return disabled;
  const { dossierId } = await params;
  const user = await getCurrentUser();
  const access = await requireDossierAccess(dossierId, user);
  if (!access.ok) return jsonError(access.status, access.error);
  const url = new URL(req.url);
  const summary = await summarizeSnapshotDiff({
    dossier: access.dossier,
    user: access.user,
    from: url.searchParams.get("from") ?? undefined,
    to: url.searchParams.get("to") ?? undefined,
  });
  if (!summary) return jsonError(404, "Two snapshots are needed for a summary");
  return NextResponse.json({ summary });
}
