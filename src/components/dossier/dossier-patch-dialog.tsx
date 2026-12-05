"use client";

import { useState } from "react";
import { Ban, Download, FileText, Loader2, Sparkles, Wand2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import type { DossierFindingDto } from "@/lib/dossier/dto";
import { minimalChange } from "@/lib/dossier/patch/word-diff";

type Options = {
  available: boolean;
  reason: string | null;
  target: { versionId: string; label: string; filename: string; revision: string | null } | null;
  references: { key: string; label: string; quotes: string[] }[];
  inverse: string | null;
};

type Plan = {
  method: "rule" | "llm";
  edits: { kind: "replace" | "delete_row"; paragraph: number; find?: string; replace?: string; reason: string; before: string; after: string }[];
  dropped: { reason: string; text: string }[];
  refused: string | null;
};

/** Changed middle of before → after, widened to whole words like the Word revision. */
function splitChange(before: string, after: string) {
  const change = minimalChange(before, after);
  return {
    head: before.slice(0, change.prefix),
    del: change.del,
    ins: change.ins,
    tail: before.slice(change.prefix + change.del.length),
  };
}

const clip = (text: string, from: "start" | "end", max = 90) =>
  text.length <= max ? text : from === "start" ? `…${text.slice(text.length - max)}` : `${text.slice(0, max)}…`;

/** "Draft a fix": pick the reference, preview the tracked changes, download the patched DOCX. */
export function DossierPatchButton({ dossierId, finding }: { dossierId: string; finding: DossierFindingDto }) {
  const [open, setOpen] = useState(false);
  const [options, setOptions] = useState<Options | null>(null);
  const [chosen, setChosen] = useState<string[]>([]);
  const [plan, setPlan] = useState<Plan | null>(null);
  const [busy, setBusy] = useState<"options" | "draft" | "download" | null>(null);
  const url = `/api/dossiers/${dossierId}/findings/${finding.id}/patch`;

  async function openDialog() {
    setOpen(true);
    setPlan(null);
    setBusy("options");
    try {
      const response = await fetch(url);
      const body = (await response.json()) as Options & { error?: string };
      if (!response.ok) throw new Error(body.error ?? "Could not load the fix options");
      setOptions(body);
      setChosen(body.references.map((r) => r.key));
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not load the fix options");
      setOpen(false);
    } finally {
      setBusy(null);
    }
  }

  async function draft() {
    setBusy("draft");
    try {
      const response = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ references: chosen, format: "preview" }) });
      const body = (await response.json()) as { plan?: Plan; error?: string };
      if (!response.ok || !body.plan) throw new Error(body.error ?? "Could not draft the fix");
      setPlan(body.plan);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not draft the fix");
    } finally {
      setBusy(null);
    }
  }

  async function download() {
    setBusy("download");
    try {
      const response = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ references: chosen, format: "docx" }) });
      if (!response.ok) {
        const body = (await response.json().catch(() => ({}))) as { error?: string };
        throw new Error(body.error ?? "Could not build the patched document");
      }
      const blob = await response.blob();
      const name = /filename="([^"]+)"/.exec(response.headers.get("Content-Disposition") ?? "")?.[1] ?? "patched.docx";
      const link = document.createElement("a");
      link.href = URL.createObjectURL(blob);
      link.download = name;
      link.click();
      URL.revokeObjectURL(link.href);
      setOpen(false);
      toast.success(`Downloaded ${name}. Open it in Word, review the tracked changes, then upload it as the next revision.`);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not build the patched document");
    } finally {
      setBusy(null);
    }
  }

  return (
    <>
      <Button size="sm" variant="outline" onClick={() => void openDialog()} data-testid="patch-open">
        <Wand2 className="size-3.5" aria-hidden />
        Draft a fix
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>Draft a tracked-change fix</DialogTitle>
            <DialogDescription>
              Andrei edits a copy of your own Word file. Each change is a Word tracked change with a comment, so you accept or
              reject it in Word and upload the result as the next revision.
            </DialogDescription>
          </DialogHeader>

          {busy === "options" || !options ? (
            <p className="flex items-center gap-2 py-6 text-sm text-[var(--muted-foreground)]">
              <Loader2 className="size-4 animate-spin" aria-hidden /> Loading…
            </p>
          ) : !options.available ? (
            <p className="my-3 rounded-md bg-[var(--muted)] p-3 text-sm" data-testid="patch-unavailable">
              {options.reason}
            </p>
          ) : (
            <div className="my-3 max-h-[60vh] space-y-4 overflow-y-auto text-sm" data-testid="patch-dialog">
              <section>
                <p className="font-medium">
                  Change <span className="font-semibold">{options.target!.label}</span>
                  {options.target!.revision ? ` (rev ${options.target!.revision})` : ""} to agree with:
                </p>
                <ul className="mt-2 space-y-1.5">
                  {options.references.map((ref) => (
                    <li key={ref.key}>
                      <label className="flex cursor-pointer items-start gap-2 rounded-md border border-[var(--border)] p-2 hover:bg-[var(--muted)]/50">
                        <input
                          type="checkbox"
                          className="mt-0.5"
                          checked={chosen.includes(ref.key)}
                          onChange={(e) => {
                            setPlan(null);
                            setChosen((current) => (e.target.checked ? [...current, ref.key] : current.filter((k) => k !== ref.key)));
                          }}
                        />
                        <span className="min-w-0">
                          <span className="font-medium">{ref.label}</span>
                          <span className="mt-0.5 block truncate text-xs text-[var(--muted-foreground)]">&ldquo;{ref.quotes[0]?.split("\n").join(" · ")}&rdquo;</span>
                        </span>
                      </label>
                    </li>
                  ))}
                  {options.inverse && (
                    <li className="flex items-start gap-2 rounded-md border border-dashed border-[var(--border)] p-2 text-xs text-[var(--muted-foreground)]" data-testid="patch-inverse">
                      <Ban className="mt-0.5 size-3.5 shrink-0" aria-hidden />
                      {options.inverse}
                    </li>
                  )}
                </ul>
              </section>

              {plan && (
                <section data-testid="patch-preview">
                  {plan.edits.length > 0 && <p className="flex items-center gap-2 font-medium">
                    {plan.method === "llm" ? <Sparkles className="size-4 text-[var(--brand-600)]" aria-hidden /> : <FileText className="size-4" aria-hidden />}
                    {plan.edits.length} tracked change{plan.edits.length === 1 ? "" : "s"}
                    <span className="text-xs font-normal text-[var(--muted-foreground)]">
                      {plan.method === "llm" ? "AI-drafted, marked as AI-generated in Word (EU AI Act Art. 50(2))" : "replaced by rule"}
                    </span>
                  </p>}
                  {plan.refused && <p className="mt-2 rounded-md bg-amber-50 p-2 text-amber-900" data-testid="patch-refused">{plan.refused}</p>}
                  <ol className="mt-2 space-y-2">
                    {plan.edits.map((edit, index) => {
                      const change = edit.kind === "delete_row" ? null : splitChange(edit.before, edit.after);
                      return (
                        <li key={index} className="rounded-md border border-[var(--border)] p-2" data-testid="patch-edit">
                          <p className="leading-relaxed">
                            {edit.kind === "delete_row" ? (
                              <>
                                <span className="mr-1 text-xs text-[var(--muted-foreground)]">Delete table row:</span>
                                <del className="bg-red-50 text-red-800">{edit.before}</del>
                              </>
                            ) : (
                              <>
                                <span className="text-[var(--muted-foreground)]">{clip(change!.head, "start")}</span>
                                {change!.del && <del className="bg-red-50 text-red-800">{change!.del}</del>}
                                {change!.ins && <ins className="bg-green-50 text-green-800 no-underline">{change!.ins}</ins>}
                                <span className="text-[var(--muted-foreground)]">{clip(change!.tail, "end")}</span>
                              </>
                            )}
                          </p>
                          <p className="mt-1 text-xs text-[var(--muted-foreground)]">{edit.reason}</p>
                        </li>
                      );
                    })}
                  </ol>
                  {plan.dropped.length > 0 && (
                    <div className="mt-2 text-xs text-[var(--muted-foreground)]">
                      <p className="font-medium">Left out (failed a safety check):</p>
                      <ul className="list-disc pl-4">
                        {plan.dropped.map((d, i) => (
                          <li key={i}>
                            {d.reason}: &ldquo;{d.text}&rdquo;
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </section>
              )}
            </div>
          )}

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setOpen(false)}>
              Close
            </Button>
            {options?.available && !plan && (
              <Button type="button" onClick={() => void draft()} disabled={busy != null || chosen.length === 0} data-testid="patch-draft">
                {busy === "draft" && <Loader2 className="size-4 animate-spin" aria-hidden />}
                Draft the fix
              </Button>
            )}
            {plan && plan.edits.length > 0 && (
              <Button type="button" onClick={() => void download()} disabled={busy != null} data-testid="patch-download" className={cn(busy === "download" && "opacity-80")}>
                {busy === "download" ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <Download className="size-4" aria-hidden />}
                Download patched DOCX
              </Button>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
