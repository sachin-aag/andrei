import { notFound } from "next/navigation";
import { DossierMatrixView } from "@/components/dossier/dossier-matrix-view";
import { getCurrentUser } from "@/lib/auth/session";
import { requireDossierAccess } from "@/lib/dossier/server/dossiers";
import { loadDossierMatrix } from "@/lib/dossier/server/report";

export const dynamic = "force-dynamic";

export default async function DossierMatrixPage({
  params,
  searchParams,
}: {
  params: Promise<{ dossierId: string }>;
  searchParams: Promise<{ snapshot?: string }>;
}) {
  const { dossierId } = await params;
  const { snapshot } = await searchParams;
  const access = await requireDossierAccess(dossierId, await getCurrentUser());
  if (!access.ok) notFound();
  return <DossierMatrixView dossierId={dossierId} data={await loadDossierMatrix(access.dossier, snapshot)} />;
}
