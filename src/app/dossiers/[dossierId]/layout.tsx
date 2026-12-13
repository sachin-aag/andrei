import { notFound, redirect } from "next/navigation";
import { AppShell } from "@/components/layout/app-shell";
import { DossierHeader } from "@/components/dossier/dossier-header";
import { getCurrentUser } from "@/lib/auth/session";
import { deviceClassOf, requireDossierAccess } from "@/lib/dossier/server/dossiers";
import { loadShellData } from "@/lib/dossier/server/shell";

export const dynamic = "force-dynamic";

export default async function DossierLayout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<{ dossierId: string }>;
}) {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  const { dossierId } = await params;
  const access = await requireDossierAccess(dossierId, user);
  if (!access.ok) notFound();

  const shell = await loadShellData(user);
  const { dossier, permission } = access;

  return (
    <AppShell
      user={user}
      initialUsers={shell.workspaceUsers}
      passwordStatus={shell.passwordStatus}
      inactivityTimeoutMinutes={shell.inactivityTimeoutMinutes}
    >
      <div className="flex h-full min-h-0 flex-col">
        <DossierHeader
          dossierId={dossier.id}
          name={dossier.name}
          deviceClass={deviceClassOf(dossier)}
          canEdit={permission === "edit"}
        />
        <div className="relative min-h-0 flex-1 overflow-auto">{children}</div>
      </div>
    </AppShell>
  );
}
