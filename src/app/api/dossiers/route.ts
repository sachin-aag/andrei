import { NextResponse } from "next/server";
import { z } from "zod";
import { getCurrentUser } from "@/lib/auth/session";
import { listWorkspaceUsers } from "@/lib/auth/workspace-users";
import { canCreateDossier } from "@/lib/dossier/access";
import { createDossier, listDossiersForUser } from "@/lib/dossier/server/dossiers";
import { dossiersDisabledResponse, jsonError } from "@/lib/dossier/server/route-helpers";

export const runtime = "nodejs";

export async function GET() {
  const disabled = dossiersDisabledResponse();
  if (disabled) return disabled;
  const user = await getCurrentUser();
  if (!user) return jsonError(401, "Unauthorized");
  const users = await listWorkspaceUsers();
  const dossiers = await listDossiersForUser(
    user,
    new Map(users.map((u) => [u.id, { name: u.name }]))
  );
  return NextResponse.json({ dossiers });
}

const createSchema = z.object({
  name: z.string().trim().min(1).max(200),
});

export async function POST(req: Request) {
  const disabled = dossiersDisabledResponse();
  if (disabled) return disabled;
  const user = await getCurrentUser();
  if (!user) return jsonError(401, "Unauthorized");
  if (!canCreateDossier(user)) return jsonError(403, "Forbidden");

  const parsed = createSchema.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) return jsonError(400, "A dossier name is required");

  const dossier = await createDossier(user, parsed.data.name);
  return NextResponse.json({ dossier: { id: dossier.id, name: dossier.name } }, { status: 201 });
}
