"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AlertTriangle, Check, ChevronDown, ChevronRight, Loader2, RefreshCw, X } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { DOSSIER_SLOTS, getSlot } from "@/lib/dossier/catalogue/slots";
import {
  dossierHref,
  type DossierAssignmentDto,
  type DossierQueueConflictDto,
  type DossierQueueDto,
  type DossierQueueFileDto,
  type DossierSlotStateDto,
} from "@/lib/dossier/dto";

type Action = Record<string, unknown> & { action: string };

const SLOT_STATE: Record<DossierSlotStateDto["state"], { label: string; variant: "success" | "warning" | "destructive" | "secondary" | "outline" }> = {
  present: { label: "Present", variant: "success" },
  queued: { label: "To confirm", variant: "warning" },
  missing: { label: "Missing", variant: "destructive" },
  missing_confirmed: { label: "Missing (confirmed)", variant: "destructive" },
  not_applicable: { label: "Not applicable", variant: "secondary" },
};

const CONFLICT_TITLE: Record<string, string> = {
  revision_conflict: "Revision differs from the index",
  doc_control_conflict: "Document control disagrees",
  near_duplicate: "Possible uncontrolled copy",
  current_unclear: "Which version is current?",
  out_of_scope: "Document for another device?",
};

const slotImpact = (key: string) => getSlot(key)?.impact ?? 9;
const pct = (value: number) => `${Math.round(value * 100)}%`;

export function DossierQueueView({
  dossierId,
  canEdit,
  initialQueue,
}: {
  dossierId: string;
  canEdit: boolean;
  initialQueue: DossierQueueDto;
}) {
  const router = useRouter();
  const [queue, setQueue] = useState(initialQueue);
  const [pending, setPending] = useState<string | null>(null);
  const [rerunning, setRerunning] = useState(false);
  const [showAccepted, setShowAccepted] = useState(false);

  async function act(key: string, action: Action, success?: string) {
    setPending(key);
    try {
      const response = await fetch(`/api/dossiers/${dossierId}/queue`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(action),
      });
      const data = (await response.json().catch(() => ({}))) as DossierQueueDto & { error?: string };
      if (!response.ok) throw new Error(data.error ?? "Could not save that decision");
      setQueue(data);
      router.refresh();
      if (success) toast.success(success);
      return true;
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not save that decision");
      return false;
    } finally {
      setPending(null);
    }
  }

  async function rerun() {
    setRerunning(true);
    try {
      await fetch(`/api/dossiers/${dossierId}/classify`, { method: "POST" });
      const response = await fetch(`/api/dossiers/${dossierId}/queue`, { cache: "no-store" });
      if (response.ok) setQueue((await response.json()) as DossierQueueDto);
      router.refresh();
    } finally {
      setRerunning(false);
    }
  }

  const live = queue.files.filter((file) => file.status !== "superseded");
  const superseded = queue.files.filter((file) => file.status === "superseded");
  const toConfirm = useMemo(
    () =>
      live
        .filter((file) => file.assignments.some((a) => a.state === "queued"))
        .sort(
          (a, b) =>
            Math.min(...a.assignments.map((x) => slotImpact(x.slotKey))) -
            Math.min(...b.assignments.map((x) => slotImpact(x.slotKey)))
        ),
    [live]
  );
  const unclassified = live.filter((file) => file.assignments.every((a) => a.state === "rejected"));
  const accepted = live.filter(
    (file) => file.assignments.length > 0 && file.assignments.every((a) => a.state !== "queued") && !unclassified.includes(file)
  );
  const confirmable = live
    .flatMap((file) => file.assignments)
    .filter((a) => a.state === "queued" || a.state === "auto_accepted")
    .map((a) => a.id);
  const decisions = queue.conflicts.length + toConfirm.length + unclassified.length;

  return (
    <div className="mx-auto max-w-5xl space-y-8 px-6 py-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2 text-sm" data-testid="queue-summary">
          <Badge variant="outline">{queue.summary.files} files</Badge>
          <Badge variant="success">{queue.summary.autoAcceptedFiles} sorted</Badge>
          <Badge variant={queue.summary.toConfirm > 0 ? "warning" : "outline"}>{queue.summary.toConfirm} to confirm</Badge>
          <Badge variant={queue.summary.unclassified > 0 ? "destructive" : "outline"}>
            {queue.summary.unclassified} unclassified
          </Badge>
          <Badge variant={queue.summary.openConflicts > 0 ? "warning" : "outline"}>
            {queue.summary.openConflicts} conflict{queue.summary.openConflicts === 1 ? "" : "s"}
          </Badge>
        </div>
        {canEdit && (
          <div className="flex gap-2">
            <Button variant="outline" size="sm" onClick={rerun} disabled={rerunning || pending != null}>
              {rerunning ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <RefreshCw className="size-4" aria-hidden />}
              Re-run sorting
            </Button>
            <Button
              size="sm"
              disabled={confirmable.length === 0 || pending != null}
              onClick={() =>
                act("batch", { action: "confirm", assignmentIds: confirmable }, `Confirmed ${confirmable.length} slot assignments`)
              }
              data-testid="queue-confirm-all"
            >
              <Check className="size-4" aria-hidden />
              Confirm all suggestions ({confirmable.length})
            </Button>
          </div>
        )}
      </div>

      {!queue.summary.scopeConfirmed && (
        <p className="rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
          The scope is not confirmed, so slot applicability uses defaults.{" "}
          <Link href={dossierHref(dossierId, "scope")} className="font-medium underline">
            Confirm the scope
          </Link>{" "}
          to get the right required slots for the class and device flags.
        </p>
      )}

      {queue.files.length === 0 ? (
        <p className="text-sm text-[var(--muted-foreground)]">
          No files yet.{" "}
          <Link href={dossierHref(dossierId, "documents")} className="font-medium text-[var(--brand-600)] hover:underline">
            Upload the dossier
          </Link>{" "}
          and the files will be sorted into slots here.
        </p>
      ) : (
        <section data-testid="queue-decisions">
          <h2 className="text-base font-semibold">Needs a decision ({decisions})</h2>
          <p className="mt-1 text-sm text-[var(--muted-foreground)]">
            Core documents (IFU, DoC, GSPR checklist, risk report, PER) come first. Nothing here counts as evidence until a
            person confirms it.
          </p>
          <div className="mt-3 space-y-3">
            {queue.conflicts.map((conflict) => (
              <ConflictCard
                key={conflict.key}
                conflict={conflict}
                canEdit={canEdit}
                busy={pending === conflict.key}
                onResolve={(resolution, versionId) =>
                  act(conflict.key, { action: "resolve", itemKey: conflict.key, resolution, versionId }, "Resolved")
                }
              />
            ))}
            {toConfirm.map((file) => (
              <FileCard key={file.versionId} file={file} canEdit={canEdit} pending={pending} act={act} />
            ))}
            {unclassified.map((file) => (
              <UnclassifiedCard key={file.versionId} file={file} canEdit={canEdit} pending={pending} act={act} />
            ))}
            {decisions === 0 && (
              <p className="rounded-md border border-[var(--border)] p-3 text-sm text-[var(--muted-foreground)]">
                Nothing waiting. Every file is sorted; review the slots below.
              </p>
            )}
          </div>
        </section>
      )}

      <SlotsSection queue={queue} canEdit={canEdit} pending={pending} act={act} />

      {accepted.length > 0 && (
        <section data-testid="queue-accepted">
          <button
            type="button"
            className="flex items-center gap-1 text-base font-semibold"
            onClick={() => setShowAccepted((value) => !value)}
          >
            {showAccepted ? <ChevronDown className="size-4" aria-hidden /> : <ChevronRight className="size-4" aria-hidden />}
            Sorted files ({accepted.length})
          </button>
          {showAccepted && (
            <div className="mt-3 space-y-2">
              {accepted.map((file) => (
                <FileCard key={file.versionId} file={file} canEdit={canEdit} pending={pending} act={act} compact />
              ))}
            </div>
          )}
        </section>
      )}

      {superseded.length > 0 && (
        <section className="text-sm text-[var(--muted-foreground)]" data-testid="queue-history">
          <h2 className="text-sm font-semibold text-[var(--foreground)]">Superseded versions ({superseded.length})</h2>
          <p className="mt-1">Kept as history; they do not count towards slots.</p>
          <ul className="mt-2 space-y-0.5">
            {superseded.map((file) => (
              <li key={file.versionId}>
                {file.docNumber} rev {file.revision ?? "?"} — {file.filename}
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

type ActFn = (key: string, action: Action, success?: string) => Promise<boolean>;

function FileHeader({ file }: { file: DossierQueueFileDto }) {
  return (
    <div className="min-w-0">
      <p className="truncate text-sm font-medium" title={file.relativePath}>
        {file.filename}
      </p>
      <p className="text-xs text-[var(--muted-foreground)]">
        {file.docNumber ? (
          <span className="font-mono">
            {file.docNumber}
            {file.revision ? ` rev ${file.revision}` : ""}
          </span>
        ) : (
          "No document number found"
        )}
        {file.issueDate ? ` · ${file.issueDate}` : ""}
        {file.title ? ` · ${file.title}` : ""}
      </p>
    </div>
  );
}

function SlotSelect({
  value,
  onChange,
  disabled,
  label,
}: {
  value: string;
  onChange: (value: string) => void;
  disabled?: boolean;
  label: string;
}) {
  return (
    <select
      aria-label={label}
      className="h-8 rounded-md border border-[var(--border)] bg-[var(--background)] px-2 text-xs"
      value={value}
      disabled={disabled}
      onChange={(event) => onChange(event.target.value)}
    >
      <option value="">{label}…</option>
      {DOSSIER_SLOTS.map((slot) => (
        <option key={slot.key} value={slot.key}>
          {slot.label}
        </option>
      ))}
    </select>
  );
}

function AssignmentRow({
  assignment,
  canEdit,
  pending,
  act,
}: {
  assignment: DossierAssignmentDto;
  canEdit: boolean;
  pending: string | null;
  act: ActFn;
}) {
  const busy = pending === assignment.id;
  const queued = assignment.state === "queued";
  return (
    <li className="flex flex-wrap items-start gap-2 py-1.5" data-testid="queue-assignment" data-slot={assignment.slotKey}>
      <div className="min-w-0 flex-1">
        <p className="text-sm">
          <span className="font-medium">{assignment.slotLabel}</span>
          {assignment.sectionAnchor && (
            <span className="text-[var(--muted-foreground)]"> · section &ldquo;{assignment.sectionAnchor}&rdquo;</span>
          )}
          <span className="ml-2 text-xs text-[var(--muted-foreground)]">
            {assignment.method === "user" ? "set by a person" : `${pct(assignment.confidence)} confidence`}
          </span>
          {assignment.state === "confirmed" && <Badge variant="success" className="ml-2">Confirmed</Badge>}
          {assignment.state === "auto_accepted" && <Badge variant="outline" className="ml-2">Auto-accepted</Badge>}
        </p>
        {assignment.evidenceQuote && (
          <p className="mt-0.5 truncate text-xs text-[var(--muted-foreground)]" title={assignment.evidenceQuote}>
            Evidence: &ldquo;{assignment.evidenceQuote}&rdquo;
          </p>
        )}
      </div>
      {canEdit && (
        <div className="flex items-center gap-1">
          {queued && (
            <Button
              size="sm"
              variant="outline"
              disabled={busy}
              onClick={() => act(assignment.id, { action: "confirm", assignmentIds: [assignment.id] }, "Confirmed")}
            >
              <Check className="size-3.5" aria-hidden />
              Confirm
            </Button>
          )}
          <SlotSelect
            label="Move to"
            value=""
            disabled={busy}
            onChange={(slotKey) =>
              slotKey && act(assignment.id, { action: "move", assignmentId: assignment.id, slotKey }, "Moved")
            }
          />
          <Button
            size="sm"
            variant="ghost"
            aria-label={`Reject ${assignment.slotLabel}`}
            disabled={busy}
            onClick={() => act(assignment.id, { action: "reject", assignmentId: assignment.id }, "Rejected")}
          >
            <X className="size-3.5" aria-hidden />
          </Button>
        </div>
      )}
    </li>
  );
}

function FileCard({
  file,
  canEdit,
  pending,
  act,
  compact,
}: {
  file: DossierQueueFileDto;
  canEdit: boolean;
  pending: string | null;
  act: ActFn;
  compact?: boolean;
}) {
  const shown = file.assignments.filter((a) => a.state !== "rejected");
  return (
    <div
      className={cn("rounded-lg border border-[var(--border)] bg-[var(--card)] p-3", compact && "py-2")}
      data-testid={compact ? "queue-sorted-file" : "queue-file"}
      data-file={file.filename}
    >
      <FileHeader file={file} />
      <ul className="mt-1 divide-y divide-[var(--border)]">
        {shown.map((assignment) => (
          <AssignmentRow key={assignment.id} assignment={assignment} canEdit={canEdit} pending={pending} act={act} />
        ))}
      </ul>
    </div>
  );
}

function UnclassifiedCard({
  file,
  canEdit,
  pending,
  act,
}: {
  file: DossierQueueFileDto;
  canEdit: boolean;
  pending: string | null;
  act: ActFn;
}) {
  return (
    <div className="rounded-lg border border-dashed border-[var(--destructive)]/50 bg-[var(--card)] p-3" data-testid="queue-unclassified" data-file={file.filename}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <FileHeader file={file} />
        {canEdit && (
          <SlotSelect
            label="Assign to slot"
            value=""
            disabled={pending === file.versionId}
            onChange={(slotKey) => slotKey && act(file.versionId, { action: "assign", versionId: file.versionId, slotKey }, "Assigned")}
          />
        )}
      </div>
      <p className="mt-1 text-xs text-[var(--muted-foreground)]">
        Unclassified files never count as evidence. Pick a slot, or &ldquo;QMS / not TD&rdquo; for reference material.
      </p>
    </div>
  );
}

function ConflictCard({
  conflict,
  canEdit,
  busy,
  onResolve,
}: {
  conflict: DossierQueueConflictDto;
  canEdit: boolean;
  busy: boolean;
  onResolve: (resolution: "acknowledged" | "pick_current", versionId?: string) => void;
}) {
  const pickable = conflict.kind === "near_duplicate" || conflict.kind === "current_unclear";
  return (
    <div className="rounded-lg border border-amber-300 bg-amber-50/60 p-3" data-testid="queue-conflict" data-kind={conflict.kind}>
      <p className="flex items-center gap-2 text-sm font-medium">
        <AlertTriangle className="size-4 text-amber-600" aria-hidden />
        {CONFLICT_TITLE[conflict.kind] ?? conflict.kind}
        {conflict.docNumber && <span className="font-mono text-xs text-[var(--muted-foreground)]">{conflict.docNumber}</span>}
      </p>
      <p className="mt-1 text-sm">{conflict.detail}</p>
      {canEdit && (
        <div className="mt-2 flex flex-wrap gap-2">
          {pickable &&
            conflict.versions.map((version) => (
              <Button key={version.id} size="sm" variant="outline" disabled={busy} onClick={() => onResolve("pick_current", version.id)}>
                Use {version.filename}
                {version.revision ? ` (rev ${version.revision})` : ""} as current
              </Button>
            ))}
          <Button size="sm" variant="outline" disabled={busy} onClick={() => onResolve("acknowledged")}>
            {conflict.kind === "revision_conflict" ? "Keep this file and flag it" : "Acknowledge"}
          </Button>
        </div>
      )}
      {conflict.kind === "revision_conflict" && (
        <p className="mt-2 text-xs text-[var(--muted-foreground)]">
          Upload the indexed revision, or correct the index. The mismatch is also checked when the report runs (C-14).
        </p>
      )}
    </div>
  );
}

function SlotsSection({
  queue,
  canEdit,
  pending,
  act,
}: {
  queue: DossierQueueDto;
  canEdit: boolean;
  pending: string | null;
  act: ActFn;
}) {
  const [naFor, setNaFor] = useState<string | null>(null);
  const [reason, setReason] = useState("");
  return (
    <section data-testid="queue-slots">
      <h2 className="text-base font-semibold">Slots</h2>
      <p className="mt-1 text-sm text-[var(--muted-foreground)]">
        Present, missing, not applicable (with a reason) and to confirm are kept apart. Not applicable always needs a reason.
      </p>
      <table className="mt-3 w-full text-sm">
        <thead>
          <tr className="border-b border-[var(--border)] text-left text-xs text-[var(--muted-foreground)]">
            <th className="py-1.5 pr-3 font-medium">Slot</th>
            <th className="py-1.5 pr-3 font-medium">State</th>
            <th className="py-1.5 pr-3 font-medium">Files / reason</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {queue.slots.map((slot) => {
            const state = SLOT_STATE[slot.state];
            const busy = pending === `slot:${slot.key}`;
            return (
              <tr key={slot.key} className="border-b border-[var(--border)] align-top last:border-0" data-testid="queue-slot" data-slot={slot.key} data-state={slot.state}>
                <td className="py-2 pr-3">{slot.label}</td>
                <td className="py-2 pr-3">
                  <Badge variant={state.variant}>{state.label}</Badge>
                </td>
                <td className="py-2 pr-3 text-xs text-[var(--muted-foreground)]">
                  {slot.state === "not_applicable" || slot.state === "missing_confirmed"
                    ? slot.reason
                    : slot.files.map((f) => `${f.filename}${f.sectionAnchor ? ` (${f.sectionAnchor})` : ""}`).join("; ")}
                  {naFor === slot.key && (
                    <form
                      className="mt-2 flex gap-2"
                      onSubmit={async (event) => {
                        event.preventDefault();
                        const ok = await act(
                          `slot:${slot.key}`,
                          { action: "slot_status", slotKey: slot.key, state: "not_applicable", reason },
                          "Marked not applicable"
                        );
                        if (ok) {
                          setNaFor(null);
                          setReason("");
                        }
                      }}
                    >
                      <Input
                        autoFocus
                        aria-label="Reason it is not applicable"
                        placeholder="Why does this slot not apply?"
                        value={reason}
                        onChange={(event) => setReason(event.target.value)}
                        className="h-8 text-xs"
                      />
                      <Button size="sm" type="submit" disabled={busy}>
                        Save
                      </Button>
                    </form>
                  )}
                </td>
                <td className="py-2 text-right">
                  {canEdit && slot.applicability === "required" && (
                    <div className="flex justify-end gap-1">
                      {(slot.state === "missing" || slot.state === "queued") && (
                        <>
                          <Button size="sm" variant="ghost" disabled={busy} onClick={() => setNaFor(slot.key)}>
                            Not applicable…
                          </Button>
                          {slot.state === "missing" && (
                            <Button
                              size="sm"
                              variant="ghost"
                              disabled={busy}
                              onClick={() => act(`slot:${slot.key}`, { action: "slot_status", slotKey: slot.key, state: "missing" }, "Marked missing")}
                            >
                              Confirm missing
                            </Button>
                          )}
                        </>
                      )}
                      {(slot.state === "not_applicable" || slot.state === "missing_confirmed") && (
                        <Button
                          size="sm"
                          variant="ghost"
                          disabled={busy}
                          onClick={() => act(`slot:${slot.key}`, { action: "slot_status", slotKey: slot.key, state: "clear" }, "Cleared")}
                        >
                          Clear
                        </Button>
                      )}
                    </div>
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {queue.notApplicableByScope.length > 0 && (
        <p className="mt-2 text-xs text-[var(--muted-foreground)]">
          Not applicable for this scope (class / device flags): {queue.notApplicableByScope.map((s) => s.label).join("; ")}
        </p>
      )}
    </section>
  );
}
