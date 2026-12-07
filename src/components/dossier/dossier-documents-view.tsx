"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  FileText,
  Folder,
  FolderUp,
  Loader2,
  Upload,
} from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import {
  collectDataTransferFiles,
  relativeUploadFilesFromList,
} from "@/lib/attachments/library-drop-files";
import { uploadDossierItems, type DossierUploadProgress } from "@/lib/dossier/client/upload-queue";
import { expandDossierUploadItems } from "@/lib/dossier/client/zip-entries";
import { dossierHref, snapshotName, type DossierFileDto, type DossierFolderDto, type DossierRegisterRowDto } from "@/lib/dossier/dto";
import { describeDocumentChange, type DocumentChange } from "@/lib/dossier/snapshot-diff";
import { buildDossierFileTree, countFilesByState, type DossierTreeFolder } from "@/lib/dossier/file-tree";

const POLL_MS = 2500;

const STATE_LABEL: Record<DossierFileDto["state"], string> = {
  uploading: "Uploading",
  processing: "Reading",
  ready: "Read",
  could_not_read: "Could not read",
};

export function DossierDocumentsView({
  dossierId,
  canEdit,
  initialFiles,
  initialFolders,
  initialRegister,
  changedSince,
}: {
  dossierId: string;
  canEdit: boolean;
  initialFiles: DossierFileDto[];
  initialFolders: DossierFolderDto[];
  initialRegister: DossierRegisterRowDto[];
  /** Documents changed since the latest snapshot (server-rendered, refreshed after each upload). */
  changedSince: { snapshot: { seq: number; label: string }; documents: DocumentChange[] } | null;
}) {
  const router = useRouter();
  const [files, setFiles] = useState(initialFiles);
  const [folders, setFolders] = useState(initialFolders);
  const [register, setRegister] = useState(initialRegister);
  // Take newer server data after a refresh (a new revision uploaded elsewhere, re-sorting) instead of the first render's.
  const [seenInitial, setSeenInitial] = useState({ initialFiles, initialFolders, initialRegister });
  if (seenInitial.initialFiles !== initialFiles || seenInitial.initialFolders !== initialFolders || seenInitial.initialRegister !== initialRegister) {
    setSeenInitial({ initialFiles, initialFolders, initialRegister });
    setFiles(initialFiles);
    setFolders(initialFolders);
    setRegister(initialRegister);
  }
  const [classifying, setClassifying] = useState(false);
  const [progress, setProgress] = useState<DossierUploadProgress | null>(null);
  const [preparing, setPreparing] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const folderInputRef = useRef<HTMLInputElement>(null);

  const counts = countFilesByState(files);
  const tree = useMemo(() => buildDossierFileTree(folders, files), [folders, files]);
  const unreadable = files.filter((file) => file.state === "could_not_read");
  const uploading = progress != null && progress.done < progress.total;
  const busy = preparing || uploading;
  const needsPolling = busy || counts.uploading + counts.processing > 0;

  const refresh = useCallback(async () => {
    const response = await fetch(`/api/dossiers/${dossierId}/files`, { cache: "no-store" });
    if (!response.ok) return;
    const data = (await response.json()) as {
      files: DossierFileDto[];
      folders: DossierFolderDto[];
      register: DossierRegisterRowDto[];
    };
    setFiles(data.files);
    setFolders(data.folders);
    setRegister(data.register);
  }, [dossierId]);

  /** Sort uploaded files into slots (rules); human decisions are kept. */
  const classify = useCallback(
    async (announce: boolean) => {
      setClassifying(true);
      try {
        const response = await fetch(`/api/dossiers/${dossierId}/classify`, { method: "POST" });
        const data = (await response.json().catch(() => ({}))) as {
          summary?: {
            files: number;
            sorted: number;
            toConfirm: number;
            unclassified: number;
            unreadable: number;
            conflicts: number;
          };
        };
        await refresh();
        router.refresh();
        if (announce && data.summary) {
          const s = data.summary;
          toast.success(
            `Sorted ${s.files} readable file${s.files === 1 ? "" : "s"}: ${s.sorted} placed, ${s.toConfirm} to confirm, ${s.unclassified} unclassified${s.conflicts ? `, ${s.conflicts} conflict${s.conflicts === 1 ? "" : "s"}` : ""}.${s.unreadable ? ` ${s.unreadable} could not be read.` : ""}`,
            { action: { label: "Open queue", onClick: () => router.push(dossierHref(dossierId, "queue")) } }
          );
        }
      } finally {
        setClassifying(false);
      }
    },
    [dossierId, refresh, router]
  );

  // PDFs are classified on their transcripts: re-sort once background reading settles.
  const inFlight = counts.uploading + counts.processing;
  const previousInFlight = useRef(inFlight);
  useEffect(() => {
    // During an upload the upload handler classifies at the end itself.
    if (previousInFlight.current > 0 && inFlight === 0 && canEdit && !busy) void classify(false);
    previousInFlight.current = inFlight;
  }, [inFlight, canEdit, busy, classify]);

  useEffect(() => {
    if (!needsPolling) return;
    const timer = window.setInterval(() => void refresh(), POLL_MS);
    return () => window.clearInterval(timer);
  }, [needsPolling, refresh]);

  async function startUpload(items: { file: File; relativePath: string }[]) {
    if (items.length === 0) return;
    setPreparing(true);
    let expanded;
    try {
      expanded = await expandDossierUploadItems(items);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not open the zip");
      setPreparing(false);
      return;
    }
    setPreparing(false);
    if (expanded.length === 0) {
      toast.message("Nothing to upload in that selection");
      return;
    }
    const result = await uploadDossierItems(dossierId, expanded, setProgress);
    if (result.failed > 0) {
      toast.error(`${result.failed} of ${result.total} files did not upload. They are listed under "Could not read".`);
    }
    await classify(true);
  }

  async function onDrop(event: React.DragEvent) {
    event.preventDefault();
    setDragOver(false);
    if (!canEdit || busy) return;
    // Snapshot handles in the drop turn (Chrome drops them after the gesture).
    const collected = await collectDataTransferFiles(event.dataTransfer);
    await startUpload(collected);
  }

  function onPicked(list: FileList | null) {
    if (!list || list.length === 0) return;
    void startUpload(relativeUploadFilesFromList(list));
  }

  return (
    <div className="mx-auto max-w-5xl px-6 py-6">
      <div className="flex flex-wrap items-center gap-2 text-sm" data-testid="dossier-file-counts">
        <Badge variant="outline">{counts.total} files</Badge>
        {counts.uploading + counts.processing > 0 && (
          <Badge variant="secondary">
            <Loader2 className="mr-1 size-3 animate-spin" aria-hidden />
            {counts.uploading + counts.processing} being read
          </Badge>
        )}
        <Badge variant="success">{counts.ready} read</Badge>
        {counts.couldNotRead > 0 && <Badge variant="destructive">{counts.couldNotRead} could not read</Badge>}
      </div>

      {changedSince && (
        <div className="mt-4 flex flex-wrap items-start justify-between gap-3 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950" data-testid="documents-changed-since">
          <div className="min-w-0">
            <p className="font-medium">
              {changedSince.documents.length} document{changedSince.documents.length === 1 ? "" : "s"} changed since{" "}
              {snapshotName(changedSince.snapshot)}
            </p>
            <p className="mt-0.5 text-xs">{changedSince.documents.map(describeDocumentChange).join(" · ")}</p>
          </div>
          <Link href={dossierHref(dossierId, "findings")} className="shrink-0 text-sm font-medium text-[var(--brand-700)] underline underline-offset-2">
            Run the checks again to see what changed
          </Link>
        </div>
      )}

      {canEdit && (
        <div
          onDragOver={(event) => {
            event.preventDefault();
            setDragOver(true);
          }}
          onDragLeave={() => setDragOver(false)}
          onDrop={onDrop}
          className={cn(
            "mt-4 rounded-lg border-2 border-dashed p-6 text-center transition-colors",
            dragOver ? "border-[var(--brand-500)] bg-[var(--brand-50,#eef2ff)]" : "border-[var(--border)]"
          )}
          data-testid="dossier-dropzone"
        >
          <Upload className="mx-auto size-6 text-[var(--muted-foreground)]" aria-hidden />
          <p className="mt-2 text-sm font-medium">Drop the dossier folder, a zip, or files here</p>
          <p className="mt-1 text-xs text-[var(--muted-foreground)]">
            Folder paths are kept as a sorting clue. Zips are unpacked in your browser. PDF, Word, Excel and CSV are
            read; anything else is listed under &ldquo;Could not read&rdquo;.
          </p>
          <div className="mt-4 flex justify-center gap-2">
            <Button variant="outline" size="sm" disabled={busy} onClick={() => fileInputRef.current?.click()}>
              <FileText className="size-4" aria-hidden />
              Upload files or zip
            </Button>
            <Button variant="outline" size="sm" disabled={busy} onClick={() => folderInputRef.current?.click()}>
              <FolderUp className="size-4" aria-hidden />
              Upload folder
            </Button>
          </div>
          <input
            ref={fileInputRef}
            type="file"
            multiple
            className="hidden"
            data-testid="dossier-file-input"
            onChange={(event) => {
              onPicked(event.target.files);
              event.target.value = "";
            }}
          />
          <input
            ref={folderInputRef}
            type="file"
            multiple
            className="hidden"
            {...({ webkitdirectory: "" } as Record<string, string>)}
            onChange={(event) => {
              onPicked(event.target.files);
              event.target.value = "";
            }}
          />
          {(preparing || progress) && (
            <div className="mx-auto mt-4 max-w-md text-left" data-testid="dossier-upload-progress">
              {preparing ? (
                <p className="text-xs text-[var(--muted-foreground)]">Opening the selection…</p>
              ) : progress ? (
                <>
                  <div className="h-1.5 w-full overflow-hidden rounded bg-[var(--muted)]">
                    <div
                      className="h-full bg-[var(--brand-600)] transition-all"
                      style={{ width: `${progress.total ? (progress.done / progress.total) * 100 : 0}%` }}
                    />
                  </div>
                  <p className="mt-1 truncate text-xs text-[var(--muted-foreground)]">
                    {progress.done < progress.total
                      ? `Uploading ${progress.done} / ${progress.total}${progress.current ? ` · ${progress.current}` : ""}`
                      : `Uploaded ${progress.total - progress.failed} / ${progress.total}`}
                  </p>
                </>
              ) : null}
            </div>
          )}
        </div>
      )}

      {unreadable.length > 0 && (
        <section className="mt-6 rounded-lg border border-[var(--destructive)]/40 bg-[var(--destructive)]/5 p-4" data-testid="dossier-could-not-read">
          <h2 className="flex items-center gap-2 text-sm font-semibold">
            <AlertTriangle className="size-4 text-[var(--destructive)]" aria-hidden />
            Could not read ({unreadable.length})
          </h2>
          <p className="mt-1 text-xs text-[var(--muted-foreground)]">
            These files are kept in the list but never count as evidence.
          </p>
          <ul className="mt-3 space-y-1 text-sm">
            {unreadable.map((file) => (
              <li key={file.id} className="flex flex-wrap gap-x-2">
                <span className="font-medium">{file.relativePath}</span>
                <span className="text-[var(--muted-foreground)]">— {file.error}</span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {(register.length > 0 || classifying) && (
        <section className="mt-6" data-testid="dossier-register">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold">Document register</h2>
            {classifying ? (
              <span className="flex items-center gap-1 text-xs text-[var(--muted-foreground)]">
                <Loader2 className="size-3 animate-spin" aria-hidden /> Sorting files…
              </span>
            ) : (
              <Link href={dossierHref(dossierId, "queue")} className="text-xs font-medium text-[var(--brand-600)] hover:underline">
                Open confirmation queue →
              </Link>
            )}
          </div>
          <table className="mt-2 w-full text-sm">
            <thead>
              <tr className="border-b border-[var(--border)] text-left text-xs text-[var(--muted-foreground)]">
                <th className="py-1.5 pr-3 font-medium">Doc number</th>
                <th className="py-1.5 pr-3 font-medium">Title</th>
                <th className="py-1.5 pr-3 font-medium">Current rev.</th>
                <th className="py-1.5 pr-3 font-medium">Versions</th>
                <th className="py-1.5 font-medium">Slots</th>
              </tr>
            </thead>
            <tbody>
              {register.map((row) => (
                <tr key={row.documentId} className="border-b border-[var(--border)] last:border-0">
                  <td className="py-1.5 pr-3 font-mono text-xs">{row.docNumber ?? "—"}</td>
                  <td className="py-1.5 pr-3">{row.title}</td>
                  <td className="py-1.5 pr-3">
                    {row.currentRevision ?? "—"}
                    {row.currentIssueDate && (
                      <span className="ml-1 text-xs text-[var(--muted-foreground)]">{row.currentIssueDate}</span>
                    )}
                  </td>
                  <td className="py-1.5 pr-3 tabular-nums">{row.versionCount}</td>
                  <td className="py-1.5 text-xs text-[var(--muted-foreground)]">{row.slotLabels.join(", ") || "Unclassified"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}

      <section className="mt-6">
        <h2 className="text-sm font-semibold">Files as uploaded</h2>
        {files.length === 0 ? (
          <p className="mt-2 text-sm text-[var(--muted-foreground)]">No files yet.</p>
        ) : (
          <div className="mt-2 rounded-lg border border-[var(--border)] bg-[var(--card)] p-2" data-testid="dossier-file-tree">
            <TreeFolder node={tree} depth={0} />
          </div>
        )}
      </section>
    </div>
  );
}

function TreeFolder({ node, depth }: { node: DossierTreeFolder; depth: number }) {
  const [open, setOpen] = useState(true);
  const children = (
    <ul>
      {node.folders.map((child) => (
        <li key={child.id}>
          <TreeFolder node={child} depth={depth + 1} />
        </li>
      ))}
      {node.files.map((file) => (
        <li key={file.id}>
          <FileRow file={file} depth={depth + 1} />
        </li>
      ))}
    </ul>
  );
  if (node.id == null) return children;
  return (
    <div>
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        className="flex w-full items-center gap-1.5 rounded px-2 py-1 text-left text-sm hover:bg-[var(--muted)]/50"
        style={{ paddingLeft: depth * 16 }}
      >
        {open ? <ChevronDown className="size-3.5" aria-hidden /> : <ChevronRight className="size-3.5" aria-hidden />}
        <Folder className="size-4 text-[var(--muted-foreground)]" aria-hidden />
        <span className="font-medium">{node.name}</span>
        <span className="text-xs text-[var(--muted-foreground)]">{node.fileCount}</span>
      </button>
      {open && children}
    </div>
  );
}

function FileRow({ file, depth }: { file: DossierFileDto; depth: number }) {
  return (
    <div
      className="flex items-center gap-2 rounded px-2 py-1 text-sm hover:bg-[var(--muted)]/40"
      style={{ paddingLeft: depth * 16 + 18 }}
      data-testid="dossier-file-row"
    >
      <FileText className="size-4 shrink-0 text-[var(--muted-foreground)]" aria-hidden />
      <span className="min-w-0 flex-1 truncate" title={file.relativePath}>
        {file.filename}
      </span>
      {file.docNumber && (
        <span className="font-mono text-xs text-[var(--muted-foreground)]">
          {file.docNumber}
          {file.revision ? ` rev ${file.revision}` : ""}
        </span>
      )}
      {file.versionStatus === "superseded" && <Badge variant="secondary">Superseded</Badge>}
      {file.extraPaths.length > 0 && (
        <span className="text-xs text-[var(--muted-foreground)]" title={file.extraPaths.join("\n")}>
          +{file.extraPaths.length} identical cop{file.extraPaths.length === 1 ? "y" : "ies"}
        </span>
      )}
      {file.pageCount != null && (
        <span className="text-xs tabular-nums text-[var(--muted-foreground)]">
          {file.pageCount} p.
        </span>
      )}
      <span
        className={cn(
          "inline-flex items-center gap-1 text-xs",
          file.state === "ready" && "text-[var(--success,#15803d)]",
          file.state === "could_not_read" && "text-[var(--destructive)]",
          (file.state === "uploading" || file.state === "processing") && "text-[var(--muted-foreground)]"
        )}
        data-state={file.state}
      >
        {file.state === "ready" && <CheckCircle2 className="size-3.5" aria-hidden />}
        {(file.state === "uploading" || file.state === "processing") && (
          <Loader2 className="size-3.5 animate-spin" aria-hidden />
        )}
        {file.state === "could_not_read" && <AlertTriangle className="size-3.5" aria-hidden />}
        {STATE_LABEL[file.state]}
      </span>
    </div>
  );
}
