import { NextResponse } from "next/server";
import { z } from "zod";
import { getCurrentUser } from "@/lib/auth/session";
import { requireDossierAccess } from "@/lib/dossier/server/dossiers";
import { loadDossierFindings } from "@/lib/dossier/server/findings";
import { dossiersDisabledResponse, jsonError } from "@/lib/dossier/server/route-helpers";
import { freezeSnapshot } from "@/lib/dossier/server/snapshot";

export const runtime = "nodejs";
/** Extraction runs one cached model call per document and family; a first run on a full dossier takes a few minutes. */
export const maxDuration = 300;

type Params = { params: Promise<{ dossierId: string }> };

const bodySchema = z.object({ label: z.string().trim().max(120).default("") });

/** Freeze the working state and run every check; responds with the findings view. */
export async function POST(req: Request, { params }: Params) {
  const disabled = dossiersDisabledResponse();
  if (disabled) return disabled;
  const { dossierId } = await params;
  const access = await requireDossierAccess(dossierId, await getCurrentUser(), "edit");
  if (!access.ok) return jsonError(access.status, access.error);
  const parsed = bodySchema.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) return jsonError(400, "Invalid snapshot label");
  const result = await freezeSnapshot({ user: access.user, dossier: access.dossier, label: parsed.data.label });
  if (!result.ok) {
    return result.code ? NextResponse.json({ error: result.error, code: result.code }, { status: result.status }) : jsonError(result.status, result.error);
  }
  return NextResponse.json(await loadDossierFindings(access.dossier, result.snapshotId));
}
