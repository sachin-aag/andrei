import type { DossierFileDto, DossierFolderDto } from "@/lib/dossier/dto";

export type DossierTreeFolder = {
  id: string | null;
  name: string;
  folders: DossierTreeFolder[];
  files: DossierFileDto[];
  /** Files anywhere below this folder. */
  fileCount: number;
};

/** Nests folders and files into the customer's upload layout (root id = null). */
export function buildDossierFileTree(
  folders: readonly DossierFolderDto[],
  files: readonly DossierFileDto[]
): DossierTreeFolder {
  const nodes = new Map<string | null, DossierTreeFolder>();
  const root: DossierTreeFolder = { id: null, name: "", folders: [], files: [], fileCount: 0 };
  nodes.set(null, root);
  for (const folder of folders) {
    nodes.set(folder.id, { id: folder.id, name: folder.name, folders: [], files: [], fileCount: 0 });
  }
  for (const folder of folders) {
    const node = nodes.get(folder.id)!;
    (nodes.get(folder.parentId) ?? root).folders.push(node);
  }
  for (const file of files) {
    (nodes.get(file.folderId) ?? root).files.push(file);
  }

  const sortAndCount = (node: DossierTreeFolder): number => {
    node.folders.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
    node.files.sort((a, b) => a.filename.localeCompare(b.filename, undefined, { numeric: true }));
    node.fileCount = node.files.length + node.folders.reduce((sum, child) => sum + sortAndCount(child), 0);
    return node.fileCount;
  };
  sortAndCount(root);
  // Drop folders that ended up empty (e.g. only duplicates were uploaded there).
  const prune = (node: DossierTreeFolder) => {
    node.folders = node.folders.filter((child) => child.fileCount > 0);
    node.folders.forEach(prune);
  };
  prune(root);
  return root;
}

export function countFilesByState(files: readonly DossierFileDto[]) {
  return {
    total: files.length,
    uploading: files.filter((f) => f.state === "uploading").length,
    processing: files.filter((f) => f.state === "processing").length,
    ready: files.filter((f) => f.state === "ready").length,
    couldNotRead: files.filter((f) => f.state === "could_not_read").length,
  };
}
