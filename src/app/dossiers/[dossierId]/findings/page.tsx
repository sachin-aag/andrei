import { notFound } from "next/navigation";
import { DossierFindingsView } from "@/components/dossier/dossier-findings-view";
import { getCurrentUser } from "@/lib/auth/session";
import { requireDossierAccess } from "@/lib/dossier/server/dossiers";
import { loadDossierFindings } from "@/lib/dossier/server/findings";

export const dynamic = "force-dynamic";

export default async function DossierFindingsPage({
  params,
  searchParams,
}: {
  params: Promise<{ dossierId: string }>;
  searchParams: Promise<{ snapshot?: string; check?: string }>;
}) {
  const { dossierId } = await params;
  const { snapshot, check } = await searchParams;
  const access = await requireDossierAccess(dossierId, await getCurrentUser());
  if (!access.ok) notFound();
  return (
    <DossierFindingsView
      dossierId={dossierId}
      canEdit={access.permission === "edit"}
      initial={await loadDossierFindings(access.dossier, snapshot)}
      initialCheck={check ?? null}
    />
  );
}
