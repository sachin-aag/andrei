import { redirect } from "next/navigation";
import { AppShell } from "@/components/layout/app-shell";
import { DossierListView } from "@/components/dossier/dossier-list-view";
import { getCurrentUser } from "@/lib/auth/session";
import { canCreateDossier } from "@/lib/dossier/access";
import { listDossiersForUser } from "@/lib/dossier/server/dossiers";
import { loadShellData } from "@/lib/dossier/server/shell";

export const dynamic = "force-dynamic";

export default async function DossiersPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");

  const shell = await loadShellData(user);
  const dossiers = await listDossiersForUser(
    user,
    new Map(shell.workspaceUsers.map((u) => [u.id, { name: u.name }]))
  );

  return (
    <AppShell
      user={user}
      initialUsers={shell.workspaceUsers}
      passwordStatus={shell.passwordStatus}
      inactivityTimeoutMinutes={shell.inactivityTimeoutMinutes}
    >
      <DossierListView dossiers={dossiers} canCreate={canCreateDossier(user)} />
    </AppShell>
  );
}
