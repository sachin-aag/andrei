import { NextResponse } from "next/server";
import { z } from "zod";
import { getCurrentUser } from "@/lib/auth/session";
import { dossierScopeSchema, parseStoredScope } from "@/lib/dossier/scope";
import { requireDossierAccess } from "@/lib/dossier/server/dossiers";
import { dossiersDisabledResponse, jsonError } from "@/lib/dossier/server/route-helpers";
import { saveDossierScope } from "@/lib/dossier/server/scope";
import { scopeFieldLabel } from "@/lib/dossier/snapshot-diff";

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
    if (!issue) return jsonError(400, "The scope could not be saved.");
    // Name the field as the form does, never the internal path ("scope.nbNumber").
    const label = scopeFieldLabel(issue.path);
    return jsonError(400, label ? `${label}: ${issue.message}` : issue.message);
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

/**
 * Keepalive draft save sent by the scope form's autosave when the tab is
 * closed or the user navigates away mid-edit. Never confirms.
 */
export async function POST(req: Request, ctx: Params) {
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const draft = new Request(req.url, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ...body, confirm: false }),
  });
  return PUT(draft, ctx);
}
