"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AlertTriangle, FileArchive, FileText, Loader2, Sparkles, Trash2 } from "lucide-react";
import PizZip from "pizzip";
import { toast } from "sonner";
import { AttachmentPreviewPanel } from "@/components/report/attachment-preview-panel";
import { kindFromMime } from "@/lib/attachments/file-types";
import { cn } from "@/lib/utils";
import { dossierHref, type DossierFileDto, type StagedFixDto } from "@/lib/dossier/dto";

type View = "working" | "original";

const fileBase = (dossierId: string, versionId: string) => `/api/dossiers/${dossierId}/files/${versionId}`;

/** Same viewer as report attachments: pdf.js for PDFs, sandboxed HTML for Word / spreadsheets. */
function previewUrl(dossierId: string, file: DossierFileDto, working: boolean): string {
  const kind = kindFromMime(file.mimeType);
  if (kind === "pdf") return fileBase(dossierId, file.id);
  return `${fileBase(dossierId, file.id)}/preview${working ? "?copy=working" : ""}`;
}

function downloadUrl(dossierId: string, file: DossierFileDto, working: boolean): string {
  return `${fileBase(dossierId, file.id)}?download=1${working ? "&copy=working" : ""}`;
}

/** Path inside the zip: the uploaded folder path, with "_andrei-fixes" on Word files that carry fixes. */
function zipPath(file: DossierFileDto, working: boolean): string {
  const path = (file.relativePath || file.filename).replace(/^\/+/, "");
  return working ? path.replace(/(\.docx)?$/i, "_andrei-fixes.docx") : path;
}

const zipName = (name: string) => `${name.replace(/[^\w.\- ]+/g, "_").trim() || "dossier"}.zip`;

/** Opens each document of the dossier; for Word files, shows the applied fixes as tracked changes and downloads them together. */
export function DossierViewer({
  dossierId,
  dossierName,
  canEdit,
  files,
  fixes,
  initialFileId,
}: {
  dossierId: string;
  dossierName: string;
  canEdit: boolean;
  files: DossierFileDto[];
  fixes: StagedFixDto[];
  initialFileId: string | null;
}) {
  const router = useRouter();
  const [selectedId, setSelectedId] = useState(initialFileId);
  const [view, setView] = useState<View>("working");
  const [removing, setRemoving] = useState<string | null>(null);
  const [zipping, setZipping] = useState<{ done: number; total: number } | null>(null);
  const selected = files.find((f) => f.id === selectedId) ?? null;
  const fixesByVersion = useMemo(() => {
    const map = new Map<string, StagedFixDto[]>();
    for (const fix of fixes) map.set(fix.versionId, [...(map.get(fix.versionId) ?? []), fix]);
    return map;
  }, [fixes]);
  const outdated = fixes.filter((f) => f.status === "outdated");
  const selectedFixes = selected ? (fixesByVersion.get(selected.id) ?? []) : [];
  const applied = selectedFixes.filter((f) => f.status === "applied");
  const kind = selected ? kindFromMime(selected.mimeType) : null;
  const showWorking = kind === "docx" && applied.length > 0 && view === "working";

  const appliedCount = (file: DossierFileDto) => (fixesByVersion.get(file.id) ?? []).filter((f) => f.status === "applied").length;
  const fixedFiles = files.filter((f) => kindFromMime(f.mimeType) === "docx" && appliedCount(f) > 0).length;

  /** Every document shown here in one zip; Word files with fixes go in as their working copy. Built in the browser. */
  async function downloadZip() {
    setZipping({ done: 0, total: files.length });
    try {
      const zip = new PizZip();
      const queue = [...files];
      let done = 0;
      const worker = async () => {
        for (let file = queue.shift(); file; file = queue.shift()) {
          const working = kindFromMime(file.mimeType) === "docx" && appliedCount(file) > 0;
          const response = await fetch(downloadUrl(dossierId, file, working));
          if (!response.ok) throw new Error(`Could not download ${file.filename}`);
          zip.file(zipPath(file, working), new Uint8Array(await response.arrayBuffer()), { binary: true });
          setZipping({ done: ++done, total: files.length });
        }
      };
      await Promise.all(Array.from({ length: Math.min(4, files.length) }, worker));
      // Office files and PDFs are compressed already; storing keeps a large dossier fast.
      const blob = new Blob([zip.generate({ type: "arraybuffer", compression: "STORE" })], { type: "application/zip" });
      const href = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = href;
      link.download = zipName(dossierName);
      link.click();
      window.setTimeout(() => URL.revokeObjectURL(href), 10_000);
      toast.success(`Downloaded ${files.length} documents${fixedFiles ? `, ${fixedFiles} with fixes as tracked changes` : ""}`);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not build the zip");
    } finally {
      setZipping(null);
    }
  }

  function select(id: string) {
    setSelectedId(id);
    setView("working");
    const url = new URL(window.location.href);
    url.searchParams.set("file", id);
    window.history.replaceState(null, "", url);
  }

  async function remove(fix: StagedFixDto) {
    setRemoving(fix.id);
    try {
      const response = await fetch(`/api/dossiers/${dossierId}/fixes/${fix.id}`, { method: "DELETE" });
      if (!response.ok) throw new Error(((await response.json().catch(() => ({}))) as { error?: string }).error ?? "Could not remove the fix");
      toast.success(`Removed the fix for ${fix.checkId}`);
      router.refresh();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not remove the fix");
    } finally {
      setRemoving(null);
    }
  }

  if (files.length === 0) {
    return (
      <div className="mx-auto max-w-3xl px-6 py-10 text-sm">
        <h2 className="text-base font-semibold">Viewer</h2>
        <p className="mt-2 text-[var(--muted-foreground)]">
          Open any document of the dossier here, with the fixes you applied shown as tracked changes.{" "}
          <Link href={dossierHref(dossierId, "documents")} className="font-medium text-[var(--brand-600)] hover:underline">
            Upload the documents
          </Link>{" "}
          first.
        </p>
      </div>
    );
  }

  return (
    <div className="flex h-full min-h-0" data-testid="dossier-viewer">
      <aside className="flex w-72 shrink-0 flex-col border-r border-[var(--border)] bg-[var(--card)]">
        <div className="border-b border-[var(--border)] px-4 py-3">
          <p className="text-xs text-[var(--muted-foreground)]">
            {files.length} documents, current revisions. Word files show the fixes you applied.
          </p>
          <button
            type="button"
            onClick={() => void downloadZip()}
            disabled={zipping != null}
            className="mt-2 inline-flex w-full items-center justify-center gap-1.5 rounded-md border border-[var(--border)] px-2.5 py-1.5 text-sm font-medium hover:bg-[var(--muted)] disabled:opacity-60"
            data-testid="viewer-download-zip"
            title={fixedFiles ? `Word files with fixes are included as their working copy (${fixedFiles})` : undefined}
          >
            {zipping ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <FileArchive className="size-4" aria-hidden />}
            {zipping ? `Zipping ${zipping.done} / ${zipping.total}…` : "Download all (zip)"}
          </button>
          {fixedFiles > 0 && !zipping && (
            <p className="mt-1 text-[11px] text-[var(--muted-foreground)]">
              {fixedFiles} Word file{fixedFiles === 1 ? "" : "s"} with fixes included as tracked changes.
            </p>
          )}
        </div>
        <ul className="min-h-0 flex-1 overflow-y-auto py-1 text-sm" aria-label="Documents">
          {files.map((file) => {
            const count = (fixesByVersion.get(file.id) ?? []).filter((f) => f.status !== "outdated").length;
            return (
              <li key={file.id}>
                <button
                  type="button"
                  onClick={() => select(file.id)}
                  aria-current={file.id === selectedId ? "true" : undefined}
                  data-testid="viewer-file"
                  data-doc={file.docNumber ?? file.filename}
                  className={cn(
                    "flex w-full items-start gap-2 px-4 py-2 text-left hover:bg-[var(--muted)]",
                    file.id === selectedId && "bg-[var(--muted)] font-medium"
                  )}
                >
                  <FileText className="mt-0.5 size-4 shrink-0 text-[var(--muted-foreground)]" aria-hidden />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate">{file.docNumber ?? file.filename}</span>
                    <span className="block truncate text-xs font-normal text-[var(--muted-foreground)]">
                      {file.docNumber ? file.filename : "Not sorted into a document yet"}
                      {file.revision ? ` · rev ${file.revision}` : ""}
                    </span>
                  </span>
                  {count > 0 && (
                    <span className="mt-0.5 shrink-0 rounded-full bg-[var(--brand-600)] px-1.5 text-[11px] font-semibold text-white" title={`${count} fix(es) applied`}>
                      {count}
                    </span>
                  )}
                </button>
              </li>
            );
          })}
        </ul>
        {outdated.length > 0 && (
          <div className="border-t border-[var(--border)] p-3 text-xs" data-testid="viewer-outdated">
            <p className="flex items-center gap-1.5 font-medium text-amber-800">
              <AlertTriangle className="size-3.5" aria-hidden /> {outdated.length} fix{outdated.length === 1 ? "" : "es"} for older revisions
            </p>
            <p className="mt-1 text-[var(--muted-foreground)]">A newer revision was uploaded after these were applied. Draft them again on the new revision if still needed.</p>
            {canEdit && (
              <ul className="mt-1.5 space-y-1">
                {outdated.map((fix) => (
                  <li key={fix.id} className="flex items-center justify-between gap-2">
                    <span className="truncate">{fix.checkId} {fix.title}</span>
                    <button type="button" className="shrink-0 text-[var(--destructive)] hover:underline" onClick={() => void remove(fix)} disabled={removing === fix.id}>
                      Remove
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </aside>

      <section className="flex min-w-0 flex-1 flex-col">
        {selected && (
          <>
            <div className="flex flex-wrap items-center gap-3 border-b border-[var(--border)] bg-[var(--card)] px-5 py-2.5">
              <p className="min-w-0 flex-1 text-xs text-[var(--muted-foreground)]" data-testid="viewer-note">
                {selected.docNumber ? <span className="mr-1 font-medium text-[var(--foreground)]">{selected.docNumber}{selected.revision ? ` rev ${selected.revision}` : ""}.</span> : null}
                {kind === "docx"
                  ? applied.length > 0
                    ? `${applied.length} fix${applied.length === 1 ? "" : "es"} applied, shown as tracked changes. Download saves the version shown; review the changes in Word and upload it as the next revision.`
                    : "No fixes applied. Confirm a finding on this document and use Draft a fix to add one."
                  : kind === "pdf"
                    ? "Shown as uploaded. Fixes are drafted for Word files only."
                    : "Shown as uploaded."}
              </p>
              {kind === "docx" && applied.length > 0 && (
                <div className="flex rounded-md border border-[var(--border)] p-0.5 text-xs" role="group" aria-label="Version shown">
                  {(
                    [
                      ["working", `With fixes (${applied.length})`],
                      ["original", "As uploaded"],
                    ] as const
                  ).map(([value, text]) => (
                    <button
                      key={value}
                      type="button"
                      aria-pressed={view === value}
                      onClick={() => setView(value)}
                      className={cn(
                        "rounded px-2.5 py-1",
                        view === value ? "bg-[var(--brand-600)] font-medium text-white" : "text-[var(--muted-foreground)] hover:text-[var(--foreground)]"
                      )}
                    >
                      {text}
                    </button>
                  ))}
                </div>
              )}
            </div>

            {selectedFixes.filter((f) => f.status !== "outdated").length > 0 && (
              <ul className="flex flex-wrap gap-2 border-b border-[var(--border)] bg-[var(--card)] px-5 py-2 text-xs" data-testid="viewer-fixes">
                {selectedFixes
                  .filter((f) => f.status !== "outdated")
                  .map((fix) => (
                    <li
                      key={fix.id}
                      data-testid="viewer-fix"
                      data-status={fix.status}
                      className={cn(
                        "flex items-center gap-1.5 rounded-full border px-2.5 py-1",
                        fix.status === "broken" ? "border-amber-300 bg-amber-50 text-amber-900" : "border-[var(--border)]"
                      )}
                      title={fix.problem ?? `${fix.edits} change(s) by ${fix.createdByName}`}
                    >
                      {fix.method === "llm" && <Sparkles className="size-3 text-[var(--brand-600)]" aria-label="AI-drafted" />}
                      <Link href={`${dossierHref(dossierId, "findings")}?check=${fix.checkId}`} className="font-medium hover:underline">
                        {fix.checkId}
                      </Link>
                      <span className="max-w-[28ch] truncate">{fix.title}</span>
                      {fix.status === "broken" && <span>· left out: {fix.problem}</span>}
                      {canEdit && (
                        <button
                          type="button"
                          className="ml-0.5 text-[var(--muted-foreground)] hover:text-[var(--destructive)]"
                          onClick={() => void remove(fix)}
                          disabled={removing === fix.id}
                          aria-label={`Remove the fix for ${fix.checkId}`}
                        >
                          {removing === fix.id ? <Loader2 className="size-3 animate-spin" aria-hidden /> : <Trash2 className="size-3" aria-hidden />}
                        </button>
                      )}
                    </li>
                  ))}
              </ul>
            )}

            {!kind ? (
              <p className="m-6 text-sm text-[var(--muted-foreground)]">Preview is not available for this file type. Download it from the Documents tab.</p>
            ) : (
            <div className="min-h-0 flex-1">
              <AttachmentPreviewPanel
                key={`${selected.id}:${showWorking}:${applied.map((f) => f.id).join(",")}`}
                attachment={{
                  id: `${selected.id}:${showWorking ? "working" : "original"}`,
                  filename: showWorking ? `${selected.filename} (with ${applied.length} fix${applied.length === 1 ? "" : "es"})` : selected.filename,
                  mimeType: selected.mimeType,
                  sizeBytes: selected.sizeBytes,
                  pageCount: selected.pageCount ?? 1,
                  processingStatus: "ready",
                  processingPage: null,
                }}
                previewUrl={previewUrl(dossierId, selected, showWorking)}
                downloadUrl={downloadUrl(dossierId, selected, showWorking)}
                showClose={false}
                testId="viewer-preview"
              />
            </div>
            )}
          </>
        )}
      </section>
    </div>
  );
}
