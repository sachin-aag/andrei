import { NextResponse } from "next/server";
import { z } from "zod";
import { getCurrentUser } from "@/lib/auth/session";
import { requireDossierAccess } from "@/lib/dossier/server/dossiers";
import { buildPatch, patchOptions, removeFindingFixes, saveResolution } from "@/lib/dossier/server/patch";
import { dossiersDisabledResponse, jsonError } from "@/lib/dossier/server/route-helpers";

export const runtime = "nodejs";
export const maxDuration = 120;

type Params = { params: Promise<{ dossierId: string; findingId: string }> };

/** What the reviewer can decide for this finding, and the documents each choice changes. */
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
  choice: z.string().max(300).nullable().default(null),
  target: z.string().max(100).nullable().default(null),
  format: z.enum(["preview", "stage", "choose"]).default("preview"),
});

/**
 * "choose": keep the reviewer's choice (no document change). "preview":
 * draft the edits one document needs under the choice. "stage": apply them
 * to that document's working copy; the tracked-change DOCX is downloaded
 * from the Viewer once every fix for it is in.
 */
export async function POST(req: Request, { params }: Params) {
  const disabled = dossiersDisabledResponse();
  if (disabled) return disabled;
  const { dossierId, findingId } = await params;
  const access = await requireDossierAccess(dossierId, await getCurrentUser(), "edit");
  if (!access.ok) return jsonError(access.status, access.error);
  const parsed = bodySchema.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) return jsonError(400, "Invalid request");
  if (parsed.data.format === "choose") {
    if (!parsed.data.choice) return jsonError(400, "Choose an option");
    const saved = await saveResolution({ user: access.user, dossier: access.dossier, findingId, choice: parsed.data.choice });
    if (!saved.ok) return jsonError(saved.status, saved.error);
    return NextResponse.json({ ok: true, removedFixes: saved.removedFixes, options: await patchOptions(access.dossier, findingId) });
  }
  const result = await buildPatch({
    user: access.user,
    dossier: access.dossier,
    findingId,
    choice: parsed.data.choice,
    targetVersionId: parsed.data.target,
    stage: parsed.data.format === "stage",
  });
  if (!result.ok) return jsonError(result.status, result.error);
  if (parsed.data.format === "stage" && !result.stagedId) return jsonError(409, result.plan.refused ?? "No change to make");
  return NextResponse.json({ plan: result.plan, target: result.target, stagedId: result.stagedId });
}

/** Take this finding's fix out of one document's working copy (?target=versionId), or out of all. */
export async function DELETE(req: Request, { params }: Params) {
  const disabled = dossiersDisabledResponse();
  if (disabled) return disabled;
  const { dossierId, findingId } = await params;
  const access = await requireDossierAccess(dossierId, await getCurrentUser(), "edit");
  if (!access.ok) return jsonError(access.status, access.error);
  const removed = await removeFindingFixes(access.user, access.dossier, findingId, new URL(req.url).searchParams.get("target"));
  if (removed == null) return jsonError(404, "Finding not found");
  if (removed === 0) return jsonError(404, "No fix is applied for this finding");
  return NextResponse.json({ ok: true, removed });
}
