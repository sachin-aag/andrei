import { NextResponse } from "next/server";
import { z } from "zod";
import { getCurrentUser } from "@/lib/auth/session";
import { dossierScopeSchema, parseStoredScope } from "@/lib/dossier/scope";
import { requireDossierAccess } from "@/lib/dossier/server/dossiers";
import { dossiersDisabledResponse, jsonError } from "@/lib/dossier/server/route-helpers";
import { saveDossierScope } from "@/lib/dossier/server/scope";

export const runtime = "nodejs";

type Params = { params: Promise<{ dossierId: string }> };

export async function GET(_req: Request, { params }: Params) {
  const disabled = dossiersDisabledResponse();
  if (disabled) return disabled;
  const { dossierId } = await params;
  const access = await requireDossierAccess(dossierId, await getCurrentUser());
  if (!access.ok) return jsonError(access.status, access.error);
  return NextResponse.json({
    scope: parseStoredScope(access.dossier.scope),
    confirmedAt: access.dossier.scopeConfirmedAt?.toISOString() ?? null,
  });
}

const putSchema = z.object({ scope: dossierScopeSchema, confirm: z.boolean().default(false) });

export async function PUT(req: Request, { params }: Params) {
  const disabled = dossiersDisabledResponse();
  if (disabled) return disabled;
  const { dossierId } = await params;
  const access = await requireDossierAccess(dossierId, await getCurrentUser(), "edit");
  if (!access.ok) return jsonError(access.status, access.error);

  const parsed = putSchema.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    return jsonError(400, issue ? `${issue.path.join(".")}: ${issue.message}` : "Invalid scope");
  }
  const result = await saveDossierScope({
    user: access.user,
    dossier: access.dossier,
    scope: parsed.data.scope,
    confirm: parsed.data.confirm,
  });
  if (!result.ok) return NextResponse.json({ error: result.error, missing: result.missing }, { status: 400 });
  return NextResponse.json(result);
}
