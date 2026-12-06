import { notFound } from "next/navigation";
import { DossierViewer } from "@/components/dossier/dossier-viewer";
import { getCurrentUser } from "@/lib/auth/session";
import { requireDossierAccess } from "@/lib/dossier/server/dossiers";
import { listDossierFiles } from "@/lib/dossier/server/files";
import { listStagedFixes } from "@/lib/dossier/server/staged-fixes";

export const dynamic = "force-dynamic";

export default async function DossierViewerPage({
  params,
  searchParams,
}: {
  params: Promise<{ dossierId: string }>;
  searchParams: Promise<{ file?: string }>;
}) {
  const { dossierId } = await params;
  const { file } = await searchParams;
  const access = await requireDossierAccess(dossierId, await getCurrentUser());
  if (!access.ok) notFound();
  const [{ files }, fixes] = await Promise.all([listDossierFiles(dossierId), listStagedFixes(dossierId)]);
  // What is in the dossier now: current revisions, plus readable files not yet sorted into a document.
  const shown = files
    .filter((f) => f.versionStatus === "current" || (f.versionStatus == null && f.state === "ready"))
    .sort((a, b) => (a.docNumber ?? "~" + a.filename).localeCompare(b.docNumber ?? "~" + b.filename, undefined, { numeric: true }));
  return (
    <DossierViewer
      dossierId={dossierId}
      dossierName={access.dossier.name}
      canEdit={access.permission === "edit"}
      files={shown}
      fixes={fixes}
      initialFileId={file && shown.some((f) => f.id === file) ? file : (shown.find((f) => fixes.some((x) => x.versionId === f.id && x.status !== "outdated"))?.id ?? shown[0]?.id ?? null)}
    />
  );
}
