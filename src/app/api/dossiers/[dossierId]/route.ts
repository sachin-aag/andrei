import { NextResponse } from "next/server";
import { z } from "zod";
import { getCurrentUser } from "@/lib/auth/session";
import {
  deleteDossier,
  deviceClassOf,
  renameDossier,
  requireDossierAccess,
} from "@/lib/dossier/server/dossiers";
import { dossiersDisabledResponse, jsonError } from "@/lib/dossier/server/route-helpers";

export const runtime = "nodejs";

type Params = { params: Promise<{ dossierId: string }> };

export async function GET(_req: Request, { params }: Params) {
  const disabled = dossiersDisabledResponse();
  if (disabled) return disabled;
  const { dossierId } = await params;
  const access = await requireDossierAccess(dossierId, await getCurrentUser());
  if (!access.ok) return jsonError(access.status, access.error);
  const { dossier, permission } = access;
  return NextResponse.json({
    dossier: {
      id: dossier.id,
      name: dossier.name,
      ownerId: dossier.ownerId,
      deviceClass: deviceClassOf(dossier),
      scope: dossier.scope,
      createdAt: dossier.createdAt.toISOString(),
      updatedAt: dossier.updatedAt.toISOString(),
      permission,
    },
  });
}

const patchSchema = z.object({
  name: z.string().trim().min(1).max(200),
});

export async function PATCH(req: Request, { params }: Params) {
  const disabled = dossiersDisabledResponse();
  if (disabled) return disabled;
  const { dossierId } = await params;
  const access = await requireDossierAccess(dossierId, await getCurrentUser(), "edit");
  if (!access.ok) return jsonError(access.status, access.error);
  const parsed = patchSchema.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) return jsonError(400, "A dossier name is required");
  const updated = await renameDossier(access.user, access.dossier, parsed.data.name);
  return NextResponse.json({ dossier: { id: updated.id, name: updated.name } });
}

export async function DELETE(_req: Request, { params }: Params) {
  const disabled = dossiersDisabledResponse();
  if (disabled) return disabled;
  const { dossierId } = await params;
  const access = await requireDossierAccess(dossierId, await getCurrentUser(), "edit");
  if (!access.ok) return jsonError(access.status, access.error);
  await deleteDossier(access.user, access.dossier);
  return NextResponse.json({ ok: true });
}
