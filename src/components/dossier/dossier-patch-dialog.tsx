"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Check, FileText, Loader2, Sparkles, Trash2, Wand2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import { dossierHref, type DossierFindingDto } from "@/lib/dossier/dto";
import { minimalChange } from "@/lib/dossier/patch/word-diff";

type Target = {
  versionId: string;
  label: string;
  filename: string | null;
  revision: string | null;
  reason: string | null;
  staged: { id: string; createdByName: string; createdAt: string } | null;
  otherFixes: number;
};

type Choice = {
  key: string;
  label: string;
  detail: string;
  action: "edit" | "record";
  engineDefault: boolean;
  value: string | null;
  sources: string[];
  targets: Target[];
  references: { label: string; quote: string }[];
};

type Options = {
  available: boolean;
  reason: string | null;
  choices: Choice[];
  chosen: string;
  resolution: DossierFindingDto["resolution"] & { byId?: string };
};

type Plan = {
  method: "rule" | "llm";
  edits: { kind: "replace" | "delete_row"; paragraph: number; find?: string; replace?: string; reason: string; before: string; after: string }[];
  dropped: { reason: string; text: string }[];
  refused: string | null;
};

export type FindingFixUpdate = Pick<DossierFindingDto, "fixVersionIds" | "resolution">;

/** Kinds where the reviewer picks which side is right before a fix is drafted. */
const CHOICE_KINDS = new Set(["inconsistent", "unsupported_claim", "outdated_reference"]);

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

function stagedVersionIds(options: Options): string[] {
  return [...new Set(options.choices.flatMap((c) => c.targets.filter((t) => t.staged).map((t) => t.versionId)))];
}

/**
 * Resolve a confirmed finding: pick which side is right (the check's own
 * assumption is preselected), then draft, preview and apply a tracked-change
 * fix in each document that choice changes. Several fixes on one document
 * download together from the Viewer.
 */
export function DossierPatchButton({
  dossierId,
  finding,
  onFixChange,
}: {
  dossierId: string;
  finding: DossierFindingDto;
  onFixChange?: (update: FindingFixUpdate) => void;
}) {
  const [open, setOpen] = useState(false);
  const [options, setOptions] = useState<Options | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [plans, setPlans] = useState<Record<string, Plan>>({});
  /** "options", "choose", or `${action}:${versionId}`. */
  const [busy, setBusy] = useState<string | null>(null);
  const router = useRouter();
  const url = `/api/dossiers/${dossierId}/findings/${finding.id}/patch`;
  const choice = options?.choices.find((c) => c.key === selected) ?? null;
  const hasChoices = (options?.choices.length ?? 0) > 1;

  async function load(): Promise<Options | null> {
    const response = await fetch(url);
    const body = (await response.json()) as Options & { error?: string };
    if (!response.ok) throw new Error(body.error ?? "Could not load the fix options");
    setOptions(body);
    return body;
  }

  function report(next: Options) {
    onFixChange?.({ fixVersionIds: stagedVersionIds(next), resolution: next.resolution ?? null });
  }

  async function openDialog() {
    setOpen(true);
    setPlans({});
    setBusy("options");
    try {
      const body = await load();
      setSelected(body?.chosen ?? null);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not load the fix options");
      setOpen(false);
    } finally {
      setBusy(null);
    }
  }

  async function post(body: Record<string, unknown>) {
    const send = () => fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    let response: Response;
    try {
      response = await send();
    } catch (error) {
      // A network failure ("Failed to fetch") gets no response at all. A preview changes nothing, so retry it once.
      if (body.format !== "preview") throw new Error("The connection dropped before the server answered. Check the working copy, then try again.", { cause: error });
      try {
        response = await send();
      } catch (retryError) {
        throw new Error("The connection dropped twice before the server answered. Try again.", { cause: retryError });
      }
    }
    const json = (await response.json().catch(() => ({}))) as { plan?: Plan; error?: string; removedFixes?: number };
    if (!response.ok) throw new Error(json.error ?? "Request failed");
    return json;
  }

  async function saveChoice() {
    if (!choice) return;
    setBusy("choose");
    try {
      const result = await post({ choice: choice.key, format: "choose" });
      const next = await load();
      if (next) report(next);
      toast.success("Decision saved", {
        description: result.removedFixes ? `${result.removedFixes} fix${result.removedFixes === 1 ? "" : "es"} for the other choice removed from the working copies.` : undefined,
      });
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not save the decision");
    } finally {
      setBusy(null);
    }
  }

  async function draft(target: Target) {
    if (!choice) return;
    setBusy(`draft:${target.versionId}`);
    try {
      const body = await post({ choice: choice.key, target: target.versionId, format: "preview" });
      if (!body.plan) throw new Error("Could not draft the fix");
      setPlans((current) => ({ ...current, [target.versionId]: body.plan! }));
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not draft the fix");
    } finally {
      setBusy(null);
    }
  }

  async function apply(target: Target) {
    if (!choice) return;
    setBusy(`apply:${target.versionId}`);
    try {
      await post({ choice: choice.key, target: target.versionId, format: "stage" });
      setPlans((current) => Object.fromEntries(Object.entries(current).filter(([versionId]) => versionId !== target.versionId)));
      const next = await load();
      if (next) report(next);
      const viewer = `${dossierHref(dossierId, "viewer")}?file=${target.versionId}`;
      toast.success(`Fix applied to the working copy of ${target.label}.`, {
        description: "Apply the other fixes for this document, then download it from the Viewer.",
        action: { label: "Open in Viewer", onClick: () => router.push(viewer) },
      });
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not apply the fix");
    } finally {
      setBusy(null);
    }
  }

  async function removeFix(target: Target) {
    setBusy(`remove:${target.versionId}`);
    try {
      const response = await fetch(`${url}?target=${encodeURIComponent(target.versionId)}`, { method: "DELETE" });
      if (!response.ok) throw new Error(((await response.json().catch(() => ({}))) as { error?: string }).error ?? "Could not remove the fix");
      const next = await load();
      if (next) report(next);
      toast.success(`Fix removed from the working copy of ${target.label}`);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not remove the fix");
    } finally {
      setBusy(null);
    }
  }

  const savedChoice = options?.resolution?.choice ?? null;
  /** Fixes the selected choice would discard (applied under another choice). */
  const discarded =
    options && choice
      ? options.choices
          .filter((c) => c.key !== choice.key)
          .flatMap((c) => c.targets.filter((t) => t.staged && !(choice.action === "edit" && choice.targets.some((x) => x.versionId === t.versionId))))
      : [];

  return (
    <>
      <Button size="sm" variant="outline" onClick={() => void openDialog()} data-testid="patch-open">
        <Wand2 className="size-3.5" aria-hidden />
        {CHOICE_KINDS.has(finding.kind) ? "Choose & fix" : "Draft a fix"}
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>{CHOICE_KINDS.has(finding.kind) ? "Resolve this finding" : "Draft a tracked-change fix"}</DialogTitle>
            <DialogDescription>
              Andrei edits a working copy of your own Word files. Apply the fixes for a document, then download it from the
              Viewer: each change is a Word tracked change with a comment, to accept or reject in Word before you upload the
              next revision.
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
              {hasChoices && (
                <section>
                  <p className="font-medium">Which is right?</p>
                  <ul className="mt-2 space-y-1.5" role="radiogroup" aria-label="Which is right?">
                    {options.choices.map((c) => (
                      <li key={c.key}>
                        <label
                          className={cn(
                            "flex cursor-pointer items-start gap-2 rounded-md border p-2 hover:bg-[var(--muted)]/50",
                            selected === c.key ? "border-[var(--brand-600)] bg-[var(--brand-600)]/5" : "border-[var(--border)]"
                          )}
                          data-testid="patch-choice"
                          data-choice={c.key}
                        >
                          <input
                            type="radio"
                            name={`choice-${finding.id}`}
                            className="mt-1"
                            checked={selected === c.key}
                            onChange={() => {
                              setSelected(c.key);
                              setPlans({});
                            }}
                          />
                          <span className="min-w-0 flex-1">
                            <span className="flex flex-wrap items-center gap-1.5">
                              <span className="font-medium">{c.label}</span>
                              {c.engineDefault && (
                                <span className="rounded-full bg-[var(--muted)] px-1.5 text-[11px] text-[var(--muted-foreground)]">the check&apos;s assumption</span>
                              )}
                              {savedChoice === c.key && (
                                <span className="rounded-full bg-[var(--brand-600)]/10 px-1.5 text-[11px] font-medium text-[var(--brand-700)]">saved decision</span>
                              )}
                            </span>
                            {c.sources.length > 0 && <span className="block text-xs text-[var(--muted-foreground)]">Said by {c.sources.join(", ")}</span>}
                            {c.detail && <span className="mt-0.5 block text-xs">{c.detail}</span>}
                          </span>
                        </label>
                      </li>
                    ))}
                  </ul>
                </section>
              )}

              {discarded.length > 0 && (
                <p className="rounded-md bg-amber-50 p-2 text-xs text-amber-900" data-testid="patch-discard-warning">
                  Choosing this removes the fix{discarded.length === 1 ? "" : "es"} already applied to {discarded.map((t) => t.label).join(", ")} for
                  the other choice.
                </p>
              )}

              {choice?.action === "record" && (
                <p className="rounded-md bg-[var(--muted)] p-3" data-testid="patch-record">
                  {choice.detail}
                </p>
              )}

              {choice?.action === "edit" && (
                <section className="space-y-3">
                  {choice.references.length > 0 && (
                    <div>
                      <p className="text-xs font-medium text-[var(--muted-foreground)]">Agree with</p>
                      <ul className="mt-1 space-y-1">
                        {choice.references.slice(0, 4).map((r, i) => (
                          <li key={i} className="truncate text-xs">
                            <span className="font-medium">{r.label}</span>
                            <span className="text-[var(--muted-foreground)]"> &ldquo;{r.quote.split("\n").join(" · ")}&rdquo;</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                  <p className="font-medium">
                    {choice.targets.length === 1 ? "Document to change" : `Documents to change (${choice.targets.length})`}
                  </p>
                  <ul className="space-y-2">
                    {choice.targets.map((target) => (
                      <TargetRow
                        key={target.versionId}
                        dossierId={dossierId}
                        target={target}
                        plan={plans[target.versionId] ?? null}
                        busy={busy}
                        onDraft={() => void draft(target)}
                        onApply={() => void apply(target)}
                        onRemove={() => void removeFix(target)}
                      />
                    ))}
                  </ul>
                </section>
              )}
            </div>
          )}

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setOpen(false)}>
              Close
            </Button>
            {options?.available && choice && hasChoices && savedChoice !== choice.key && (
              <Button
                type="button"
                variant={choice.action === "record" ? "default" : "outline"}
                onClick={() => void saveChoice()}
                disabled={busy != null}
                data-testid="patch-save-choice"
              >
                {busy === "choose" && <Loader2 className="size-4 animate-spin" aria-hidden />}
                Save decision
              </Button>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

function TargetRow({
  dossierId,
  target,
  plan,
  busy,
  onDraft,
  onApply,
  onRemove,
}: {
  dossierId: string;
  target: Target;
  plan: Plan | null;
  busy: string | null;
  onDraft: () => void;
  onApply: () => void;
  onRemove: () => void;
}) {
  const mine = (action: string) => busy === `${action}:${target.versionId}`;
  return (
    <li className="rounded-md border border-[var(--border)] p-2.5" data-testid="patch-target" data-version={target.versionId}>
      <div className="flex flex-wrap items-center gap-2">
        <FileText className="size-4 shrink-0 text-[var(--muted-foreground)]" aria-hidden />
        <span className="font-medium">{target.label}</span>
        {target.revision && <span className="text-xs text-[var(--muted-foreground)]">rev {target.revision}</span>}
        {target.staged && (
          <span className="inline-flex items-center gap-1 rounded-full bg-[var(--brand-600)]/10 px-2 py-0.5 text-xs font-medium text-[var(--brand-600)]" data-testid="patch-staged">
            <Check className="size-3" aria-hidden /> Applied by {target.staged.createdByName}
          </span>
        )}
        <span className="flex-1" />
        {target.staged && !plan && (
          <>
            <Link href={`${dossierHref(dossierId, "viewer")}?file=${target.versionId}`} className="text-xs font-medium text-[var(--brand-600)] hover:underline">
              Viewer
            </Link>
            <Button type="button" size="sm" variant="ghost" onClick={onRemove} disabled={busy != null} data-testid="patch-remove">
              {mine("remove") ? <Loader2 className="size-3.5 animate-spin" aria-hidden /> : <Trash2 className="size-3.5" aria-hidden />}
              Remove
            </Button>
          </>
        )}
        {!target.reason && !plan && (
          <Button type="button" size="sm" variant={target.staged ? "outline" : "default"} onClick={onDraft} disabled={busy != null} data-testid="patch-draft">
            {mine("draft") && <Loader2 className="size-3.5 animate-spin" aria-hidden />}
            {target.staged ? "Draft again" : "Draft the fix"}
          </Button>
        )}
      </div>
      {target.reason && <p className="mt-1.5 text-xs text-[var(--muted-foreground)]" data-testid="patch-unavailable">{target.reason}</p>}
      {!plan && target.otherFixes > 0 && (
        <p className="mt-1 text-xs text-[var(--muted-foreground)]">
          {target.otherFixes} other fix{target.otherFixes === 1 ? " is" : "es are"} already applied to this document; a draft builds on {target.otherFixes === 1 ? "it" : "them"}.
        </p>
      )}
      {plan && (
        <div className="mt-2" data-testid="patch-preview">
          {plan.edits.length > 0 && (
            <p className="flex items-center gap-2 font-medium">
              {plan.method === "llm" ? <Sparkles className="size-4 text-[var(--brand-600)]" aria-hidden /> : <FileText className="size-4" aria-hidden />}
              {plan.edits.length} tracked change{plan.edits.length === 1 ? "" : "s"}
              <span className="text-xs font-normal text-[var(--muted-foreground)]">
                {plan.method === "llm" ? "AI-drafted, marked as AI-generated in Word (EU AI Act Art. 50(2))" : "replaced by rule"}
              </span>
            </p>
          )}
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
          <div className="mt-2 flex justify-end gap-2">
            <Button type="button" size="sm" variant="ghost" onClick={onDraft} disabled={busy != null}>
              {mine("draft") && <Loader2 className="size-3.5 animate-spin" aria-hidden />}
              Draft again
            </Button>
            {plan.edits.length > 0 && (
              <Button type="button" size="sm" onClick={onApply} disabled={busy != null} data-testid="patch-apply">
                {mine("apply") ? <Loader2 className="size-3.5 animate-spin" aria-hidden /> : <Check className="size-3.5" aria-hidden />}
                {target.staged ? "Replace the applied fix" : "Apply fix"}
              </Button>
            )}
          </div>
        </div>
      )}
    </li>
  );
}
