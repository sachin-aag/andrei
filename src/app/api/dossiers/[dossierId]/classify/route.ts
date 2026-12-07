import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth/session";
import { classifyDossier } from "@/lib/dossier/server/classify";
import { requireDossierAccess } from "@/lib/dossier/server/dossiers";
import { loadDossierQueue } from "@/lib/dossier/server/queue";
import { dossiersDisabledResponse, jsonError } from "@/lib/dossier/server/route-helpers";

export const runtime = "nodejs";
export const maxDuration = 120;

/** Re-run rule classification over every readable file (human decisions are kept). */
export async function POST(_req: Request, { params }: { params: Promise<{ dossierId: string }> }) {
  const disabled = dossiersDisabledResponse();
  if (disabled) return disabled;
  const { dossierId } = await params;
  const access = await requireDossierAccess(dossierId, await getCurrentUser(), "edit");
  if (!access.ok) return jsonError(access.status, access.error);
  const run = await classifyDossier({ user: access.user, dossier: access.dossier });
  // Report what the queue now shows (human decisions included), in files,
  // so the numbers add up and match the Confirmation queue tab.
  const queue = await loadDossierQueue(access.dossier);
  return NextResponse.json({
    summary: {
      files: queue.summary.files,
      sorted: queue.summary.autoAcceptedFiles,
      toConfirm: queue.summary.toConfirm,
      unclassified: queue.summary.unclassified,
      unreadable: queue.summary.unreadable,
      conflicts: queue.summary.openConflicts,
      documents: run.documents,
    },
  });
}
