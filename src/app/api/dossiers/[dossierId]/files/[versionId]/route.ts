import { NextResponse } from "next/server";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { dossierDocumentVersions } from "@/db/schema";
import { getCurrentUser } from "@/lib/auth/session";
import { requireDossierAccess } from "@/lib/dossier/server/dossiers";
import { markDossierFileFailed } from "@/lib/dossier/server/files";
import { dossiersDisabledResponse, jsonError } from "@/lib/dossier/server/route-helpers";

export const runtime = "nodejs";

const patchSchema = z.object({
  uploadFailed: z.literal(true),
  error: z.string().max(500).default("Upload failed"),
});

/** The browser reports a failed byte upload so the file shows in "could not read". */
export async function PATCH(
  req: Request,
  { params }: { params: Promise<{ dossierId: string; versionId: string }> }
) {
  const disabled = dossiersDisabledResponse();
  if (disabled) return disabled;
  const { dossierId, versionId } = await params;
  const access = await requireDossierAccess(dossierId, await getCurrentUser(), "edit");
  if (!access.ok) return jsonError(access.status, access.error);
  const parsed = patchSchema.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) return jsonError(400, "Invalid payload");

  const [version] = await db
    .select({ id: dossierDocumentVersions.id })
    .from(dossierDocumentVersions)
    .where(and(eq(dossierDocumentVersions.id, versionId), eq(dossierDocumentVersions.dossierId, dossierId)))
    .limit(1);
  if (!version) return jsonError(404, "Not found");
  await markDossierFileFailed(versionId, parsed.data.error);
  return NextResponse.json({ ok: true });
}
