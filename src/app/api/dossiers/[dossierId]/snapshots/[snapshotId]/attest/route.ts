import { NextResponse } from "next/server";
import { z } from "zod";
import { getCurrentUser } from "@/lib/auth/session";
import { attestSnapshot } from "@/lib/dossier/server/attest";
import { requireDossierAccess } from "@/lib/dossier/server/dossiers";
import { dossiersDisabledResponse, jsonError } from "@/lib/dossier/server/route-helpers";

export const runtime = "nodejs";

const bodySchema = z.object({ password: z.string().min(1, "Enter your password to attest.") });

/** Attest the latest snapshot as reviewed (password re-authentication). */
export async function POST(req: Request, { params }: { params: Promise<{ dossierId: string; snapshotId: string }> }) {
  const disabled = dossiersDisabledResponse();
  if (disabled) return disabled;
  const { dossierId, snapshotId } = await params;
  const access = await requireDossierAccess(dossierId, await getCurrentUser(), "edit");
  if (!access.ok) return jsonError(access.status, access.error);
  const parsed = bodySchema.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) return jsonError(400, parsed.error.issues[0]?.message ?? "Invalid request");
  const result = await attestSnapshot({ user: access.user, dossier: access.dossier, snapshotId, password: parsed.data.password });
  if (!result.ok) return jsonError(result.status, result.error);
  return NextResponse.json(result.attestation);
}
