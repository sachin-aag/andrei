import { NextResponse } from "next/server";
import { and, eq, isNull } from "drizzle-orm";
import { db } from "@/db";
import { dossierDocumentVersions } from "@/db/schema";
import { docxBufferToPreviewHtml } from "@/lib/attachments/docx-preview";
import { attachmentBufferToPreviewHtml } from "@/lib/attachments/html-preview";
import { kindFromMime, usesHtmlPreview } from "@/lib/attachments/file-types";
import { getCurrentUser } from "@/lib/auth/session";
import { requireDossierAccess } from "@/lib/dossier/server/dossiers";
import { dossiersDisabledResponse, jsonError } from "@/lib/dossier/server/route-helpers";
import { loadWorkingCopy, readVersionBuffer, workingCopyDocx } from "@/lib/dossier/server/staged-fixes";

export const runtime = "nodejs";
export const maxDuration = 60;

/**
 * Read-only HTML preview of a dossier file for the Viewer, through the same
 * renderer as report attachments (strict CSP, no scripts, shown in a
 * sandboxed iframe). Word files show tracked changes: the customer's own,
 * and with `copy=working` the fixes applied to the working copy.
 */
export async function GET(req: Request, { params }: { params: Promise<{ dossierId: string; versionId: string }> }) {
  const disabled = dossiersDisabledResponse();
  if (disabled) return disabled;
  const { dossierId, versionId } = await params;
  const access = await requireDossierAccess(dossierId, await getCurrentUser());
  if (!access.ok) return jsonError(access.status, access.error);
  const [version] = await db
    .select()
    .from(dossierDocumentVersions)
    .where(and(eq(dossierDocumentVersions.id, versionId), eq(dossierDocumentVersions.dossierId, dossierId), isNull(dossierDocumentVersions.deletedAt)))
    .limit(1);
  if (!version?.assetId) return jsonError(404, "File not found");
  const kind = kindFromMime(version.mimeType);
  if (!kind || !usesHtmlPreview(kind)) return jsonError(400, "Preview is only available for Word, CSV, and Excel files");

  let html: string;
  try {
    if (kind === "docx") {
      const working = new URL(req.url).searchParams.get("copy") === "working";
      const buffer = working ? workingCopyDocx(await loadWorkingCopy(version)).buffer : await readVersionBuffer(version.assetId);
      html = await docxBufferToPreviewHtml(buffer, { title: version.filename, trackedChanges: true });
    } else {
      html = await attachmentBufferToPreviewHtml(kind, await readVersionBuffer(version.assetId), { title: version.filename });
    }
  } catch (error) {
    console.error("[dossier-preview] html render failed", { versionId, kind, error });
    return jsonError(502, "Could not render the document preview");
  }
  return new NextResponse(html, {
    status: 200,
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "default-src 'none'; img-src data:; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'",
    },
  });
}
