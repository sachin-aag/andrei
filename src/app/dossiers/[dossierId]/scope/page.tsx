import { notFound } from "next/navigation";
import { DossierScopeForm } from "@/components/dossier/dossier-scope-form";
import { getCurrentUser } from "@/lib/auth/session";
import { parseStoredScope } from "@/lib/dossier/scope";
import { requireDossierAccess } from "@/lib/dossier/server/dossiers";
import { loadOnboardingProgress } from "@/lib/dossier/server/progress";

export const dynamic = "force-dynamic";

export default async function DossierScopePage({
  params,
}: {
  params: Promise<{ dossierId: string }>;
}) {
  const { dossierId } = await params;
  const access = await requireDossierAccess(dossierId, await getCurrentUser());
  if (!access.ok) notFound();
  const progress = await loadOnboardingProgress(access.dossier);
  return (
    <DossierScopeForm
      dossierId={dossierId}
      canEdit={access.permission === "edit"}
      initialScope={parseStoredScope(access.dossier.scope)}
      initialConfirmedAt={access.dossier.scopeConfirmedAt?.toISOString() ?? null}
      fileCount={progress.fileCount}
    />
  );
}
