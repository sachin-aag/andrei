import { NextResponse } from "next/server";
import { z } from "zod";
import { browserOriginFromRequest } from "@/lib/attachments/browser-origin";
import { getCurrentUser } from "@/lib/auth/session";
import { isIgnorableDossierPath } from "@/lib/dossier/file-status";
import { requireDossierAccess } from "@/lib/dossier/server/dossiers";
import { listDossierFiles, reserveDossierFile } from "@/lib/dossier/server/files";
import { dossiersDisabledResponse, jsonError } from "@/lib/dossier/server/route-helpers";

export const runtime = "nodejs";

type Params = { params: Promise<{ dossierId: string }> };

export async function GET(_req: Request, { params }: Params) {
  const disabled = dossiersDisabledResponse();
  if (disabled) return disabled;
  const { dossierId } = await params;
  const access = await requireDossierAccess(dossierId, await getCurrentUser());
  if (!access.ok) return jsonError(access.status, access.error);
  return NextResponse.json(await listDossierFiles(dossierId));
}

const reserveSchema = z.object({
  filename: z.string().min(1).max(255),
  mimeType: z.string().max(255).default(""),
  sizeBytes: z.number().int().nonnegative(),
  relativePath: z.string().min(1).max(1024),
});

/** Register one file (folder path kept) and return a resumable upload URL when the type is readable. */
export async function POST(req: Request, { params }: Params) {
  const disabled = dossiersDisabledResponse();
  if (disabled) return disabled;
  const { dossierId } = await params;
  const access = await requireDossierAccess(dossierId, await getCurrentUser(), "edit");
  if (!access.ok) return jsonError(access.status, access.error);

  const parsed = reserveSchema.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) return jsonError(400, "Invalid payload");
  if (isIgnorableDossierPath(parsed.data.relativePath)) {
    return NextResponse.json({ ignored: true });
  }

  const result = await reserveDossierFile({
    user: access.user,
    dossier: access.dossier,
    ...parsed.data,
    origin: browserOriginFromRequest(req),
  });
  if (!result.ok) return jsonError(result.status, result.error);
  return NextResponse.json({ versionId: result.versionId, uploadUrl: result.uploadUrl });
}
