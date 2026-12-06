import { NextResponse } from "next/server";
import { and, eq, isNull } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { dossierDocumentVersions } from "@/db/schema";
import { getCurrentUser } from "@/lib/auth/session";
import { requireDossierAccess } from "@/lib/dossier/server/dossiers";
import { auditActorFromUser, recordAuditEvent } from "@/lib/audit";
import { markDossierFileFailed } from "@/lib/dossier/server/files";
import { dossiersDisabledResponse, jsonError } from "@/lib/dossier/server/route-helpers";
import { loadWorkingCopy, readVersionBuffer, workingCopyDocx } from "@/lib/dossier/server/staged-fixes";

export const runtime = "nodejs";

const DOCX_MIME = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";

/**
 * The file's bytes for the Viewer. `copy=working` returns the DOCX with every
 * applied fix as Word tracked changes; `download=1` sends it as an attachment
 * (recorded in the audit trail for the working copy).
 */
export async function GET(req: Request, { params }: { params: Promise<{ dossierId: string; versionId: string }> }) {
  const disabled = dossiersDisabledResponse();
  if (disabled) return disabled;
  const { dossierId, versionId } = await params;
  const access = await requireDossierAccess(dossierId, await getCurrentUser());
  if (!access.ok) return jsonError(access.status, access.error);
  const url = new URL(req.url);
  const working = url.searchParams.get("copy") === "working";
  const download = url.searchParams.get("download") === "1";
  const [version] = await db
    .select()
    .from(dossierDocumentVersions)
    .where(and(eq(dossierDocumentVersions.id, versionId), eq(dossierDocumentVersions.dossierId, dossierId), isNull(dossierDocumentVersions.deletedAt)))
    .limit(1);
  if (!version?.assetId) return jsonError(404, "File not found");

  let bytes: Buffer;
  let filename = version.filename;
  let mime = version.mimeType || "application/octet-stream";
  if (working) {
    if (!version.mimeType.includes("wordprocessingml")) return jsonError(409, "Only Word files have a working copy");
    const copy = await loadWorkingCopy(version);
    const result = workingCopyDocx(copy);
    bytes = result.buffer;
    mime = DOCX_MIME;
    filename = `${version.filename.replace(/\.docx$/i, "")}_andrei-fixes.docx`;
    if (download) {
      await recordAuditEvent({
        actor: auditActorFromUser(access.user),
        action: "dossier_patch_generated",
        entityType: "dossier",
        entityId: dossierId,
        summary: `Downloaded the working copy of ${version.filename} with ${result.applied} fix${result.applied === 1 ? "" : "es"} as tracked changes`,
        newValue: { fixes: copy.composition.applied, left_out: copy.composition.broken },
        metadata: { versionId },
      });
    }
  } else {
    bytes = await readVersionBuffer(version.assetId);
  }
  // Only PDF and Word render inline; anything else an uploader sent (HTML, SVG …) downloads.
  const inline = !download && (mime === "application/pdf" || mime === DOCX_MIME);
  return new Response(new Uint8Array(bytes), {
    headers: {
      "Content-Type": inline ? mime : "application/octet-stream",
      "Content-Disposition": `${inline ? "inline" : "attachment"}; filename="${filename.replace(/[^\w.\- ]/g, "_")}"`,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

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
