import { NextResponse } from "next/server";
import { z } from "zod";
import { getCurrentUser } from "@/lib/auth/session";
import { requireDossierAccess } from "@/lib/dossier/server/dossiers";
import { buildPatch, patchOptions } from "@/lib/dossier/server/patch";
import { dossiersDisabledResponse, jsonError } from "@/lib/dossier/server/route-helpers";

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
  format: z.enum(["preview", "docx"]).default("preview"),
});

/** Preview the drafted edits (JSON) or download the patched copy of the customer's DOCX. */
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
    download: parsed.data.format === "docx",
  });
  if (!result.ok) return jsonError(result.status, result.error);
  if (parsed.data.format === "docx") {
    if (!result.file) return jsonError(409, result.plan.refused ?? "No change to make");
    return new Response(new Uint8Array(result.file.buffer), {
      headers: {
        "Content-Type": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        "Content-Disposition": `attachment; filename="${result.file.filename.replace(/"/g, "")}"`,
        "Cache-Control": "no-store",
      },
    });
  }
  return NextResponse.json({ plan: result.plan, target: result.target });
}
