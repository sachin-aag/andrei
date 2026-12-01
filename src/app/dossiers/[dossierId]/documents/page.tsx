import { notFound } from "next/navigation";
import { DossierDocumentsView } from "@/components/dossier/dossier-documents-view";
import { getCurrentUser } from "@/lib/auth/session";
import { requireDossierAccess } from "@/lib/dossier/server/dossiers";
import { listDossierFiles } from "@/lib/dossier/server/files";

export const dynamic = "force-dynamic";

export default async function DossierDocumentsPage({
  params,
}: {
  params: Promise<{ dossierId: string }>;
}) {
  const { dossierId } = await params;
  const access = await requireDossierAccess(dossierId, await getCurrentUser());
  if (!access.ok) notFound();
  const { files, folders, register } = await listDossierFiles(dossierId);
  return (
    <DossierDocumentsView
      dossierId={dossierId}
      canEdit={access.permission === "edit"}
      initialFiles={files}
      initialFolders={folders}
      initialRegister={register}
    />
  );
}
