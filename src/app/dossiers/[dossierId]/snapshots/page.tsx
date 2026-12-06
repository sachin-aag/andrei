import { notFound } from "next/navigation";
import { DossierSnapshotsView } from "@/components/dossier/dossier-snapshots-view";
import { getCurrentUser } from "@/lib/auth/session";
import { requireDossierAccess } from "@/lib/dossier/server/dossiers";
import { loadSnapshotDiff } from "@/lib/dossier/server/snapshot-diff";

export const dynamic = "force-dynamic";

export default async function DossierSnapshotsPage({
  params,
  searchParams,
}: {
  params: Promise<{ dossierId: string }>;
  searchParams: Promise<{ from?: string; to?: string }>;
}) {
  const { dossierId } = await params;
  const { from, to } = await searchParams;
  const access = await requireDossierAccess(dossierId, await getCurrentUser());
  if (!access.ok) notFound();
  return <DossierSnapshotsView dossierId={dossierId} view={await loadSnapshotDiff(access.dossier, { from, to })} />;
}
