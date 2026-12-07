import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth/session";
import { classifyDossier, hasUnclassifiedVersions } from "@/lib/dossier/server/classify";
import { requireDossierAccess } from "@/lib/dossier/server/dossiers";
import { dossiersDisabledResponse, jsonError } from "@/lib/dossier/server/route-helpers";
import { prefillDossierScope } from "@/lib/dossier/server/scope";

export const runtime = "nodejs";

/** Suggest scope values from uploaded identity documents (DoC, certificate, device description). */
export async function POST(_req: Request, { params }: { params: Promise<{ dossierId: string }> }) {
  const disabled = dossiersDisabledResponse();
  if (disabled) return disabled;
  const { dossierId } = await params;
  const access = await requireDossierAccess(dossierId, await getCurrentUser(), "edit");
  if (!access.ok) return jsonError(access.status, access.error);
  // Pre-fill reads current revisions only, which needs files grouped into
  // documents first; sort any file uploaded since the last run.
  if (await hasUnclassifiedVersions(dossierId)) {
    await classifyDossier({ user: access.user, dossier: access.dossier });
  }
  return NextResponse.json(await prefillDossierScope(dossierId));
}
