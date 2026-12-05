import { notFound } from "next/navigation";
import { DossierQueueView } from "@/components/dossier/dossier-queue-view";
import { getCurrentUser } from "@/lib/auth/session";
import { requireDossierAccess } from "@/lib/dossier/server/dossiers";
import { loadDossierQueue } from "@/lib/dossier/server/queue";

export const dynamic = "force-dynamic";

export default async function DossierQueuePage({
  params,
}: {
  params: Promise<{ dossierId: string }>;
}) {
  const { dossierId } = await params;
  const access = await requireDossierAccess(dossierId, await getCurrentUser());
  if (!access.ok) notFound();
  return (
    <DossierQueueView
      dossierId={dossierId}
      canEdit={access.permission === "edit"}
      initialQueue={await loadDossierQueue(access.dossier)}
    />
  );
}
