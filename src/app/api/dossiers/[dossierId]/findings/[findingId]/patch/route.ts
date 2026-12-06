import { NextResponse } from "next/server";
import { z } from "zod";
import { getCurrentUser } from "@/lib/auth/session";
import { requireDossierAccess } from "@/lib/dossier/server/dossiers";
import { buildPatch, patchOptions } from "@/lib/dossier/server/patch";
import { dossiersDisabledResponse, jsonError } from "@/lib/dossier/server/route-helpers";
import { removeStagedFix } from "@/lib/dossier/server/staged-fixes";

export const runtime = "nodejs";
export const maxDuration = 120;

type Params = { params: Promise<{ dossierId: string; findingId: string }> };

/** Can a tracked-change fix be drafted for this finding, and against which references. */
export async function GET(_req: Request, { params }: Params) {
  const disabled = dossiersDisabledResponse();
  if (disabled) return disabled;
  const { dossierId, findingId } = await params;
  const access = await requireDossierAccess(dossierId, await getCurrentUser(), "edit");
  if (!access.ok) return jsonError(access.status, access.error);
  const options = await patchOptions(access.dossier, findingId);
  if (!options) return jsonError(404, "Finding not found");
  return NextResponse.json(options);
}

const bodySchema = z.object({
  references: z.array(z.string().max(200)).max(20).default([]),
  format: z.enum(["preview", "stage"]).default("preview"),
});

/**
 * Preview the drafted edits, or apply them to the document's working copy
 * ("stage"). The tracked-change DOCX is downloaded from the Viewer, once
 * every fix for that document is in.
 */
export async function POST(req: Request, { params }: Params) {
  const disabled = dossiersDisabledResponse();
  if (disabled) return disabled;
  const { dossierId, findingId } = await params;
  const access = await requireDossierAccess(dossierId, await getCurrentUser(), "edit");
  if (!access.ok) return jsonError(access.status, access.error);
  const parsed = bodySchema.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) return jsonError(400, "Invalid request");
  const result = await buildPatch({
    user: access.user,
    dossier: access.dossier,
    findingId,
    references: parsed.data.references,
    stage: parsed.data.format === "stage",
  });
  if (!result.ok) return jsonError(result.status, result.error);
  if (parsed.data.format === "stage" && !result.stagedId) return jsonError(409, result.plan.refused ?? "No change to make");
  return NextResponse.json({ plan: result.plan, target: result.target, stagedId: result.stagedId });
}

/** Take this finding's fix out of the working copy. */
export async function DELETE(_req: Request, { params }: Params) {
  const disabled = dossiersDisabledResponse();
  if (disabled) return disabled;
  const { dossierId, findingId } = await params;
  const access = await requireDossierAccess(dossierId, await getCurrentUser(), "edit");
  if (!access.ok) return jsonError(access.status, access.error);
  const options = await patchOptions(access.dossier, findingId);
  if (!options?.staged) return jsonError(404, "No fix is applied for this finding");
  await removeStagedFix(access.user, access.dossier, options.staged.id);
  return NextResponse.json({ ok: true });
}
