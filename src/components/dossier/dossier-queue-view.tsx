"use client";

import { Fragment, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AlertTriangle, Check, Loader2, Plus, RefreshCw } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectSeparator,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { cn } from "@/lib/utils";
import { DOSSIER_SLOTS, getSlot, SLOT_GROUP_LABELS, SLOT_GROUPS, slotDisplayLabel, type SlotGroup } from "@/lib/dossier/catalogue/slots";
import {
  dossierHref,
  type DossierAssignmentDto,
  type DossierQueueConflictDto,
  type DossierQueueDto,
  type DossierQueueFileDto,
  type DossierSlotStateDto,
} from "@/lib/dossier/dto";

type Action = Record<string, unknown> & { action: string };

type SlotStateKey = DossierSlotStateDto["state"] | "not_required";

/** Chip and coverage-strip styling per slot state (same colour in both places). */
const SLOT_STATE: Record<SlotStateKey, { label: string; chip: string; segment: string }> = {
  present: {
    label: "Present",
    chip: "bg-green-700/10 text-green-800",
    segment: "bg-[var(--success)]",
  },
  queued: {
    label: "To confirm",
    chip: "bg-amber-500/15 text-amber-800",
    segment: "bg-amber-400",
  },
  missing: {
    label: "Missing",
    chip: "bg-red-600/10 text-red-700",
    segment: "bg-[var(--destructive)]",
  },
  missing_confirmed: {
    label: "Missing",
    chip: "bg-red-600/10 text-red-700",
    segment:
      "bg-[repeating-linear-gradient(135deg,var(--destructive)_0_3px,color-mix(in_srgb,var(--destructive)_45%,white)_3px_6px)]",
  },
  not_applicable: {
    label: "Not applicable",
    chip: "bg-[var(--muted)] text-[var(--muted-foreground)]",
    segment: "bg-[var(--border)]",
  },
  not_required: {
    label: "Not required",
    chip: "border border-dashed border-[var(--border)] text-[var(--muted-foreground)]",
    segment: "border border-dashed border-[var(--muted-foreground)]/50 bg-transparent",
  },
};

const stateOf = (row: { slot: DossierSlotStateDto | null }): SlotStateKey => row.slot?.state ?? "not_required";

const CONFLICT_TITLE: Record<string, string> = {
  revision_conflict: "Revision differs from the index",
  doc_control_conflict: "Document control disagrees",
  near_duplicate: "Possible uncontrolled copy",
  current_unclear: "Which version is current?",
  out_of_scope: "Document for another device?",
};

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
  // A server refresh (router.refresh after a scope or file change) brings a
  // newer queue: take it, or the tab shows the old sorting until a reload.
  const [seenInitial, setSeenInitial] = useState(initialQueue);
  if (seenInitial !== initialQueue) {
    setSeenInitial(initialQueue);
    setQueue(initialQueue);
  }
  const [pending, setPending] = useState<string | null>(null);
  const [rerunning, setRerunning] = useState(false);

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
      const run = await fetch(`/api/dossiers/${dossierId}/classify`, { method: "POST" });
      if (!run.ok) {
        const data = (await run.json().catch(() => ({}))) as { error?: string };
        throw new Error(data.error ?? "Sorting could not be re-run. Try again.");
      }
      const response = await fetch(`/api/dossiers/${dossierId}/queue`, { cache: "no-store" });
      if (!response.ok) throw new Error("Sorting ran, but the queue could not be reloaded. Reload the page.");
      setQueue((await response.json()) as DossierQueueDto);
      router.refresh();
      toast.success("Files sorted again");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Sorting could not be re-run. Try again.");
    } finally {
      setRerunning(false);
    }
  }

  const live = queue.files.filter((file) => file.status !== "superseded");
  const superseded = queue.files.filter((file) => file.status === "superseded");
  const unclassified = live.filter((file) => file.assignments.every((a) => a.state === "rejected"));
  const confirmable = live
    .flatMap((file) => file.assignments)
    .filter((a) => a.state === "queued" || a.state === "auto_accepted")
    .map((a) => a.id);
  const rows = buildRows(queue, live, unclassified);
  const decisionRows = rows.table.filter((row) => row.needsDecision).length;

  return (
    <div className="mx-auto max-w-7xl space-y-8 px-6 py-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2 text-sm" data-testid="queue-summary">
          <Badge variant="outline">{queue.summary.files} files</Badge>
          {queue.summary.unreadable > 0 && (
            <Link href={dossierHref(dossierId, "documents")} className="text-xs text-[var(--muted-foreground)] underline-offset-2 hover:underline">
              +{queue.summary.unreadable} could not be read
            </Link>
          )}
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

      {queue.files.length === 0 && (
        <p className="text-sm text-[var(--muted-foreground)]">
          No files yet.{" "}
          <Link href={dossierHref(dossierId, "documents")} className="font-medium text-[var(--brand-600)] hover:underline">
            Upload the dossier
          </Link>{" "}
          and the files will be sorted into slots here.
        </p>
      )}

      {rows.unhosted.length > 0 && (
        <div className="space-y-2">
          {rows.unhosted.map((conflict) => (
            <ConflictNote key={conflict.key} conflict={conflict} canEdit={canEdit} pending={pending} act={act} />
          ))}
        </div>
      )}

      <SlotTable
        rows={rows.table}
        decisionRows={decisionRows}
        notApplicableByScope={queue.notApplicableByScope}
        files={live.filter((file) => file.status !== "superseded")}
        canEdit={canEdit}
        pending={pending}
        act={act}
      />

      {unclassified.length > 0 && (
        <section data-testid="queue-unclassified-section">
          <h2 className="text-base font-semibold">Could not be classified ({unclassified.length})</h2>
          <p className="mt-1 text-sm text-[var(--muted-foreground)]">
            No slot matched these files. They never count as evidence until you pick a slot, or &ldquo;QMS / not TD&rdquo; for
            reference material.
          </p>
          <div className="mt-3 divide-y divide-[var(--border)] rounded-lg border border-[var(--border)] bg-[var(--card)]">
            {unclassified.map((file) => (
              <UnclassifiedRow
                key={file.versionId}
                file={file}
                conflicts={rows.unclassifiedConflicts.get(file.versionId) ?? []}
                canEdit={canEdit}
                pending={pending}
                act={act}
              />
            ))}
          </div>
        </section>
      )}

      {superseded.length > 0 && (
        <details className="text-sm text-[var(--muted-foreground)]" data-testid="queue-history">
          <summary className="cursor-pointer text-sm font-semibold text-[var(--foreground)]">
            Superseded versions ({superseded.length})
          </summary>
          <p className="mt-1">Kept as history; they do not count towards slots.</p>
          <ul className="mt-2 space-y-0.5">
            {superseded.map((file) => (
              <li key={file.versionId}>
                {file.docNumber} rev {file.revision ?? "?"} — {file.filename}
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}

/** A slot's catalogue group, or `unrecognised` for a key this build does not know. */
type RowGroup = SlotGroup | "unrecognised";

const ROW_GROUP_LABELS: Record<RowGroup, string> = {
  ...SLOT_GROUP_LABELS,
  unrecognised: "Not in this checklist",
};


type SlotRow = {
  key: string;
  label: string;
  group: RowGroup;
  /** Null for a slot the scope does not require that a file was still put in. */
  slot: DossierSlotStateDto | null;
  entries: { file: DossierQueueFileDto; assignment: DossierAssignmentDto; conflicts: DossierQueueConflictDto[] }[];
  needsDecision: boolean;
};

const GROUP_ORDER = new Map<RowGroup, number>([...SLOT_GROUPS, "unrecognised" as const].map((group, index) => [group, index]));
/** Slot index in the catalogue; groups are contiguous only after sorting by group first. */
const SLOT_ORDER = new Map(DOSSIER_SLOTS.map((slot, index) => [slot.key, index]));
const rowGroupOf = (key: string): RowGroup => getSlot(key)?.group ?? "unrecognised";

/**
 * One row per slot in Annex II / III order, each file that fills it with its
 * own actions. Every open conflict is shown once, on the first place its
 * file appears: a slot row, else the unclassified list, else above the table.
 */
function buildRows(queue: DossierQueueDto, live: DossierQueueFileDto[], unclassified: DossierQueueFileDto[]) {
  const shownAssignments = live.flatMap((file) =>
    file.assignments.filter((a) => a.state !== "rejected").map((assignment) => ({ file, assignment }))
  );
  const bySlot = new Map<string, typeof shownAssignments>();
  for (const entry of shownAssignments) {
    const list = bySlot.get(entry.assignment.slotKey) ?? [];
    list.push(entry);
    bySlot.set(entry.assignment.slotKey, list);
  }
  const knownSlots = new Set(queue.slots.map((slot) => slot.key));
  const extraKeys = [...bySlot.keys()].filter((key) => !knownSlots.has(key));
  const base = [
    ...queue.slots.map((slot) => ({ key: slot.key, label: slot.label, slot })),
    ...extraKeys.map((key) => ({ key, label: slotDisplayLabel(key), slot: null })),
  ];

  const hosted = new Set<string>();
  const take = (versionId: string) =>
    queue.conflicts.filter((conflict) => {
      if (hosted.has(conflict.key) || !conflict.versions.some((v) => v.id === versionId)) return false;
      hosted.add(conflict.key);
      return true;
    });

  base.sort(
    (a, b) =>
      GROUP_ORDER.get(rowGroupOf(a.key))! - GROUP_ORDER.get(rowGroupOf(b.key))! ||
      (SLOT_ORDER.get(a.key) ?? 999) - (SLOT_ORDER.get(b.key) ?? 999) ||
      a.key.localeCompare(b.key)
  );
  const table: SlotRow[] = base.map(({ key, label, slot }) => {
    const entries = (bySlot.get(key) ?? [])
      .sort((a, b) => Number(a.assignment.sectionAnchor != null) - Number(b.assignment.sectionAnchor != null))
      .map((entry) => ({ ...entry, conflicts: take(entry.file.versionId) }));
    const needsDecision =
      entries.some((entry) => entry.assignment.state === "queued" || entry.conflicts.length > 0) ||
      slot?.state === "missing" ||
      slot?.state === "queued";
    return { key, label, group: rowGroupOf(key), slot, entries, needsDecision };
  });
  const unclassifiedConflicts = new Map(unclassified.map((file) => [file.versionId, take(file.versionId)]));
  const unhosted = queue.conflicts.filter((conflict) => !hosted.has(conflict.key));
  return { table, unclassifiedConflicts, unhosted };
}

/** "2 of 5 present"; a group with nothing the scope requires says so instead of "0 of 0". */
function groupSummary(group: RowGroup, rows: SlotRow[]): string {
  if (group === "unrecognised") return "filed under a slot this checklist does not have";
  const counted = rows.filter((row) => row.slot && row.slot.state !== "not_applicable");
  if (counted.length === 0) return "not required for this scope";
  return `${counted.filter((row) => row.slot!.state === "present").length} of ${counted.length} present`;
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
  onChange,
  disabled,
  label,
}: {
  value?: string;
  onChange: (value: string) => void;
  disabled?: boolean;
  label: string;
}) {
  return (
    <Select value="" onValueChange={onChange} disabled={disabled}>
      <SelectTrigger aria-label={label} className="h-8 w-32 bg-[var(--background)] text-xs">
        <SelectValue placeholder={label} />
      </SelectTrigger>
      <SelectContent className="max-h-80">
        {DOSSIER_SLOTS.map((slot) => (
          <SelectItem key={slot.key} value={slot.key} className="text-xs">
            {slot.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

function AssignmentBadge({ assignment }: { assignment: DossierAssignmentDto }) {
  if (assignment.state === "confirmed") return <Badge variant="success">Confirmed</Badge>;
  if (assignment.state === "queued") {
    return <Badge variant="warning">To confirm · {pct(assignment.confidence)}</Badge>;
  }
  return (
    <span className="text-xs text-[var(--muted-foreground)]">
      {assignment.method === "user" ? "Set by a person" : `Auto · ${pct(assignment.confidence)}`}
    </span>
  );
}

function UnclassifiedRow({
  file,
  conflicts,
  canEdit,
  pending,
  act,
}: {
  file: DossierQueueFileDto;
  conflicts: DossierQueueConflictDto[];
  canEdit: boolean;
  pending: string | null;
  act: ActFn;
}) {
  return (
    <div className="p-3" data-testid="queue-unclassified" data-file={file.filename}>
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
      {conflicts.map((conflict) => (
        <ConflictNote key={conflict.key} conflict={conflict} canEdit={canEdit} pending={pending} act={act} />
      ))}
    </div>
  );
}

function ConflictNote({
  conflict,
  canEdit,
  pending,
  act,
}: {
  conflict: DossierQueueConflictDto;
  canEdit: boolean;
  pending: string | null;
  act: ActFn;
}) {
  const busy = pending === conflict.key;
  const resolve = (resolution: "acknowledged" | "pick_current", versionId?: string) =>
    act(conflict.key, { action: "resolve", itemKey: conflict.key, resolution, versionId }, "Resolved");
  const pickable = conflict.kind === "near_duplicate" || conflict.kind === "current_unclear";
  return (
    <div className="mt-1 rounded-md border border-amber-300 bg-amber-50/60 p-2.5" data-testid="queue-conflict" data-kind={conflict.kind}>
      <p className="flex items-center gap-2 text-sm font-medium">
        <AlertTriangle className="size-4 shrink-0 text-amber-600" aria-hidden />
        {CONFLICT_TITLE[conflict.kind] ?? conflict.kind}
      </p>
      <p className="mt-1 text-sm">{conflict.detail}</p>
      {conflict.kind === "revision_conflict" && (
        <p className="mt-1 text-xs text-[var(--muted-foreground)]">
          Upload the indexed revision, or correct the index. The mismatch is also checked when the report runs (C-14).
        </p>
      )}
      {canEdit && (
        <div className="mt-2 flex flex-wrap gap-2">
          {pickable &&
            conflict.versions.map((version) => (
              <Button key={version.id} size="sm" variant="outline" disabled={busy} onClick={() => resolve("pick_current", version.id)}>
                Use {version.filename}
                {version.revision ? ` (rev ${version.revision})` : ""} as current
              </Button>
            ))}
          <Button size="sm" variant="outline" disabled={busy} onClick={() => resolve("acknowledged")}>
            {conflict.kind === "revision_conflict" ? "Keep this file and flag it" : "Acknowledge"}
          </Button>
        </div>
      )}
    </div>
  );
}

/**
 * Text cell that looks like plain text until focused. Saves on blur or
 * Enter when the value changed; Escape reverts.
 */
function InlineText({
  value,
  placeholder,
  label,
  disabled,
  autoFocus,
  onSave,
}: {
  value: string;
  placeholder: string;
  label: string;
  disabled?: boolean;
  autoFocus?: boolean;
  onSave: (value: string) => Promise<boolean> | void;
}) {
  const [draft, setDraft] = useState(value);
  const [synced, setSynced] = useState(value);
  const inputRef = useRef<HTMLInputElement>(null);
  // Focus once enabled: a cell asked to take focus right after a save
  // mounts disabled while that save is still settling.
  useEffect(() => {
    if (autoFocus && !disabled) inputRef.current?.focus();
  }, [autoFocus, disabled]);
  if (value !== synced) {
    setSynced(value);
    setDraft(value);
  }
  return (
    <input
      aria-label={label}
      placeholder={placeholder}
      value={draft}
      disabled={disabled}
      ref={inputRef}
      onChange={(event) => setDraft(event.target.value)}
      onBlur={async () => {
        if (draft.trim() === value.trim()) return;
        const ok = await onSave(draft.trim());
        if (ok === false) setDraft(value);
      }}
      onKeyDown={(event) => {
        if (event.key === "Enter") event.currentTarget.blur();
        if (event.key === "Escape") {
          setDraft(value);
          requestAnimationFrame(() => (event.target as HTMLInputElement).blur());
        }
      }}
      className="h-8 w-full rounded-md border border-transparent bg-transparent px-2 text-xs placeholder:text-[var(--muted-foreground)] hover:border-[var(--border)] focus:border-[var(--ring)] focus:bg-[var(--background)] focus:outline-none disabled:hover:border-transparent"
    />
  );
}

const MISSING = "state:missing";
const NOT_APPLICABLE = "state:not_applicable";
const fileValue = (versionId: string) => `file:${versionId}`;

function SlotTable({
  rows,
  decisionRows,
  notApplicableByScope,
  files,
  canEdit,
  pending,
  act,
}: {
  rows: SlotRow[];
  decisionRows: number;
  notApplicableByScope: { key: string; label: string }[];
  files: DossierQueueFileDto[];
  canEdit: boolean;
  pending: string | null;
  act: ActFn;
}) {
  /** Slot picked as "Not applicable" whose reason has not been saved yet. */
  const [naDraft, setNaDraft] = useState<string | null>(null);
  /** `${slotKey}|${versionId}` just picked: its section box takes focus. */
  const [focusKey, setFocusKey] = useState<string | null>(null);
  const [onlyDecisions, setOnlyDecisions] = useState(false);
  const [flash, setFlash] = useState<string | null>(null);
  const visible = onlyDecisions ? rows.filter((row) => row.needsDecision) : rows;
  const groups: { group: RowGroup; rows: SlotRow[] }[] = [];
  for (const row of visible) {
    const last = groups.at(-1);
    if (last?.group === row.group) last.rows.push(row);
    else groups.push({ group: row.group, rows: [row] });
  }

  const jumpTo = (key: string) => {
    if (onlyDecisions && !visible.some((row) => row.key === key)) setOnlyDecisions(false);
    requestAnimationFrame(() => {
      document.getElementById(`slot-${key}`)?.scrollIntoView({ behavior: "smooth", block: "center" });
      setFlash(key);
      window.setTimeout(() => setFlash((current) => (current === key ? null : current)), 1600);
    });
  };

  /**
   * The one control per slot: pick a file (fills the slot, state follows),
   * "Missing" (takes this file out, or clears a not-applicable mark) or
   * "Not applicable" (asks for a reason first).
   */
  const choose = async (row: SlotRow, entry: SlotRow["entries"][number] | null, value: string) => {
    const slotKey = `slot:${row.key}`;
    const markedNa = row.slot?.state === "not_applicable" || row.slot?.state === "missing_confirmed";
    if (value === NOT_APPLICABLE) {
      setNaDraft(row.key);
      return;
    }
    setNaDraft(null);
    if (value === MISSING) {
      if (entry) await act(entry.assignment.id, { action: "reject", assignmentId: entry.assignment.id }, "Removed from slot");
      else if (markedNa) await act(slotKey, { action: "slot_status", slotKey: row.key, state: "clear" }, "Marked missing");
      return;
    }
    const versionId = value.slice("file:".length);
    if (entry?.file.versionId === versionId) return;
    if (markedNa && !(await act(slotKey, { action: "slot_status", slotKey: row.key, state: "clear" }))) return;
    if (entry && !(await act(entry.assignment.id, { action: "reject", assignmentId: entry.assignment.id }))) return;
    if (await act(slotKey, { action: "assign", versionId, slotKey: row.key }, "Document added")) {
      setFocusKey(`${row.key}|${versionId}`);
    }
  };

  const saveNotApplicable = async (row: SlotRow, reason: string) => {
    // Same rule as the server; checked here so a short reason never becomes a failed request.
    if (reason.trim().length < 5) {
      toast.error("Give a reason (at least a few words) for marking the slot not applicable");
      return false;
    }
    const ok = await act(
      `slot:${row.key}`,
      { action: "slot_status", slotKey: row.key, state: "not_applicable", reason },
      "Marked not applicable"
    );
    if (!ok) return false;
    setNaDraft(null);
    for (const entry of row.entries) {
      await act(entry.assignment.id, { action: "reject", assignmentId: entry.assignment.id });
    }
    return true;
  };

  return (
    <section data-testid="queue-slots">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold">Slots</h2>
          <p className="mt-1 max-w-2xl text-sm text-[var(--muted-foreground)]">
            In Annex II and III order. Pick the document for each slot, or mark it missing or not applicable; the state
            follows. Suggestions count as evidence once confirmed.
          </p>
        </div>
        <div className="flex rounded-md border border-[var(--border)] p-0.5 text-xs" role="group" aria-label="Show slots">
          {[
            { value: false, label: `All (${rows.length})` },
            { value: true, label: `Needs a decision (${decisionRows})` },
          ].map((option) => (
            <button
              key={option.label}
              type="button"
              aria-pressed={onlyDecisions === option.value}
              onClick={() => setOnlyDecisions(option.value)}
              className={cn(
                "rounded px-2.5 py-1 transition-colors",
                onlyDecisions === option.value
                  ? "bg-[var(--brand-600)] font-medium text-white"
                  : "text-[var(--muted-foreground)] hover:text-[var(--foreground)]"
              )}
            >
              {option.label}
            </button>
          ))}
        </div>
      </div>
      <CoverageStrip rows={rows} onJump={jumpTo} />
      <div className="mt-4 overflow-x-auto rounded-lg border border-[var(--border)] bg-[var(--card)]">
        <table className="w-full min-w-[60rem] table-fixed text-sm">
          <colgroup>
            <col className="w-48" />
            <col className="w-36" />
            <col />
            <col className="w-60" />
            <col className="w-52" />
          </colgroup>
          <thead>
            <tr className="border-b border-[var(--border)] text-left text-xs text-[var(--muted-foreground)]">
              <th className="px-3 py-2 font-medium">Slot</th>
              <th className="px-3 py-2 font-medium">State</th>
              <th className="px-3 py-2 font-medium">Document</th>
              <th className="px-3 py-2 font-medium">Section / reason</th>
              <th className="px-3 py-2">
                <span className="sr-only">Actions</span>
              </th>
            </tr>
          </thead>
          {visible.length === 0 && (
            <tbody>
              <tr>
                <td colSpan={5} className="px-3 py-4 text-center text-sm text-[var(--muted-foreground)]">
                  Nothing needs a decision.
                </td>
              </tr>
            </tbody>
          )}
          {groups.map(({ group, rows: groupRows }) => (
            <Fragment key={group}>
              <tbody>
                <tr className="border-b border-[var(--border)] bg-[var(--muted)]/50">
                  <th colSpan={5} scope="rowgroup" className="px-3 py-1.5 text-left text-xs font-semibold text-[var(--foreground)]">
                    {ROW_GROUP_LABELS[group]}
                    <span className="ml-2 font-normal text-[var(--muted-foreground)]">
                      {groupSummary(group, groupRows)}
                    </span>
                  </th>
                </tr>
              </tbody>
              {groupRows.map((row) => {
                const slot = row.slot;
                const busy = pending === `slot:${row.key}`;
                const editable = canEdit && slot != null;
                const notApplicable = naDraft === row.key || slot?.state === "not_applicable";
                const span = Math.max(1, row.entries.length + row.entries.filter((e) => e.conflicts.length > 0).length);
                const inRow = new Set(row.entries.map((e) => e.file.versionId));
                const reasonInput = (
                  <InlineText
                    key={`${row.key}-na-${naDraft === row.key}`}
                    label="Reason it is not applicable"
                    placeholder="Why does this slot not apply? (required)"
                    value={naDraft === row.key ? "" : (slot?.reason ?? "")}
                    disabled={!editable || busy}
                    autoFocus={naDraft === row.key}
                    onSave={(reason) => saveNotApplicable(row, reason)}
                  />
                );
                const slotCells = (
                  <>
                    <td rowSpan={span} className="border-r border-[var(--border)] px-3 py-2 align-top">
                      <p className="py-1 font-medium">{row.label}</p>
                    </td>
                    <td rowSpan={span} className="border-r border-[var(--border)] px-3 py-2 align-top">
                      <div className="py-1">
                        <SlotStateBadge slot={slot} />
                      </div>
                    </td>
                  </>
                );
                return (
                  <tbody
                    key={row.key}
                    id={`slot-${row.key}`}
                    className={cn(
                      "group/slot scroll-mt-24 border-b border-[var(--border)] transition-[box-shadow] duration-500 last:border-0",
                      flash === row.key && "bg-[var(--brand-50,#eef2f8)] shadow-[inset_3px_0_0_var(--brand-600)]"
                    )}
                    data-testid="queue-slot"
                    data-slot={row.key}
                    data-state={slot?.state ?? "not_required"}
                  >
                    {row.entries.length === 0 || notApplicable ? (
                      <tr className="align-top">
                        {slotCells}
                        <td className="px-3 py-2">
                          {canEdit ? (
                            <DocumentPicker
                              slotLabel={row.label}
                              files={files}
                              value={notApplicable ? NOT_APPLICABLE : MISSING}
                              allowStates
                              disabled={busy}
                              onChoose={(value) => void choose(row, null, value)}
                            >
                              <span className="text-[var(--muted-foreground)]">
                                {notApplicable ? "Not applicable" : "No document. Choose one…"}
                              </span>
                            </DocumentPicker>
                          ) : (
                            <span className="text-xs text-[var(--muted-foreground)]">
                              {notApplicable ? "Not applicable" : "No file found"}
                            </span>
                          )}
                        </td>
                        <td className="px-3 py-2">
                          {notApplicable ? reasonInput : <span className="px-2 text-xs text-[var(--muted-foreground)]">—</span>}
                        </td>
                        <td />
                      </tr>
                    ) : (
                      row.entries.map((entry, index) => {
                        const assignment = entry.assignment;
                        const fileBusy = pending === assignment.id || busy;
                        const last = index === row.entries.length - 1;
                        return (
                          <Fragment key={assignment.id}>
                            <tr
                              className={cn("align-top", index > 0 && "border-t border-dashed border-[var(--border)]")}
                              data-testid="queue-file"
                              data-file={entry.file.filename}
                              data-assignment-state={assignment.state}
                            >
                              {index === 0 && slotCells}
                              <td className="px-3 py-2">
                                {canEdit ? (
                                  <DocumentPicker
                                    slotLabel={row.label}
                                    files={files.filter((file) => file.versionId === entry.file.versionId || !inRow.has(file.versionId))}
                                    value={fileValue(entry.file.versionId)}
                                    allowStates
                                    disabled={fileBusy}
                                    onChoose={(value) => void choose(row, entry, value)}
                                  >
                                    <span
                                      className="truncate font-medium"
                                      title={`${entry.file.relativePath}${assignment.evidenceQuote ? `\nEvidence: ${assignment.evidenceQuote}` : ""}`}
                                    >
                                      {entry.file.filename}
                                    </span>
                                  </DocumentPicker>
                                ) : (
                                  <p className="truncate py-1 font-medium">{entry.file.filename}</p>
                                )}
                                <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 px-2 text-xs text-[var(--muted-foreground)]">
                                  {entry.file.docNumber && (
                                    <span className="font-mono">
                                      {entry.file.docNumber}
                                      {entry.file.revision ? ` rev ${entry.file.revision}` : ""}
                                    </span>
                                  )}
                                  <span className="truncate">{entry.file.title ?? "No title found"}</span>
                                  <AssignmentBadge assignment={assignment} />
                                </div>
                                {canEdit && last && files.some((file) => !inRow.has(file.versionId)) && (
                                  <DocumentPicker
                                    slotLabel={row.label}
                                    files={files.filter((file) => !inRow.has(file.versionId))}
                                    value=""
                                    add
                                    disabled={busy}
                                    onChoose={(value) => void choose(row, null, value)}
                                  >
                                    <Plus className="size-3.5" aria-hidden />
                                    Add another document
                                  </DocumentPicker>
                                )}
                              </td>
                              <td className="px-3 py-2">
                                <InlineText
                                  label={`Section of ${entry.file.filename} used for ${row.label}`}
                                  placeholder="Whole document"
                                  value={assignment.sectionAnchor ?? ""}
                                  disabled={!canEdit || fileBusy}
                                  autoFocus={focusKey === `${row.key}|${entry.file.versionId}`}
                                  onSave={(sectionAnchor) =>
                                    act(assignment.id, { action: "set_section", assignmentId: assignment.id, sectionAnchor }, "Section saved")
                                  }
                                />
                              </td>
                              <td className="px-3 py-2">
                                {canEdit && (
                                  <div className="flex items-center justify-end gap-1">
                                    {assignment.state === "queued" && (
                                      <Button
                                        size="sm"
                                        variant="outline"
                                        disabled={fileBusy}
                                        onClick={() => act(assignment.id, { action: "confirm", assignmentIds: [assignment.id] }, "Confirmed")}
                                      >
                                        <Check className="size-3.5" aria-hidden />
                                        Confirm
                                      </Button>
                                    )}
                                    <SlotSelect
                                      label="Move to"
                                      value=""
                                      disabled={fileBusy}
                                      onChange={(slotKey) =>
                                        slotKey && act(assignment.id, { action: "move", assignmentId: assignment.id, slotKey }, "Moved")
                                      }
                                    />
                                  </div>
                                )}
                              </td>
                            </tr>
                            {entry.conflicts.length > 0 && (
                              <tr>
                                <td colSpan={3} className="px-3 pb-3">
                                  {entry.conflicts.map((conflict) => (
                                    <ConflictNote key={conflict.key} conflict={conflict} canEdit={canEdit} pending={pending} act={act} />
                                  ))}
                                </td>
                              </tr>
                            )}
                          </Fragment>
                        );
                      })
                    )}
                  </tbody>
                );
              })}
            </Fragment>
          ))}
        </table>
      </div>
      {notApplicableByScope.length > 0 && (
        <p className="mt-2 text-xs text-[var(--muted-foreground)]">
          Not applicable for this scope (class / device flags): {notApplicableByScope.map((s) => s.label).join("; ")}
        </p>
      )}
    </section>
  );
}

function SlotStateBadge({ slot }: { slot: DossierSlotStateDto | null }) {
  const state = SLOT_STATE[slot?.state ?? "not_required"];
  return (
    <span className={cn("inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-medium", state.chip)}>
      <span className={cn("size-2 shrink-0 rounded-full", state.segment)} aria-hidden />
      {state.label}
    </span>
  );
}

/**
 * The dossier at a glance: one segment per slot in Annex order, grouped by
 * area, coloured by state. Clicking a segment scrolls to its row.
 */
function CoverageStrip({ rows, onJump }: { rows: SlotRow[]; onJump: (key: string) => void }) {
  const groups: { group: RowGroup; rows: SlotRow[] }[] = [];
  for (const row of rows) {
    const last = groups.at(-1);
    if (last?.group === row.group) last.rows.push(row);
    else groups.push({ group: row.group, rows: [row] });
  }
  const counts = new Map<SlotStateKey, number>();
  for (const row of rows) counts.set(stateOf(row), (counts.get(stateOf(row)) ?? 0) + 1);
  const legendOrder: SlotStateKey[] = ["present", "queued", "missing", "missing_confirmed", "not_applicable", "not_required"];
  return (
    <div className="mt-4" data-testid="queue-coverage">
      <div className="flex items-end gap-2 overflow-x-auto pb-1">
        {groups.map(({ group, rows: groupRows }) => (
          <div key={group} className="min-w-0" style={{ flexGrow: groupRows.length, flexBasis: 0 }}>
            <div className="flex gap-0.5">
              {groupRows.map((row) => {
                const state = SLOT_STATE[stateOf(row)];
                return (
                  <button
                    key={row.key}
                    type="button"
                    onClick={() => onJump(row.key)}
                    title={`${row.label}: ${state.label}`}
                    aria-label={`${row.label}: ${state.label}. Show in table`}
                    className={cn(
                      "h-7 min-w-2.5 flex-1 rounded-[3px] transition-transform hover:-translate-y-0.5 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ring)]",
                      state.segment
                    )}
                  />
                );
              })}
            </div>
            <p className="mt-1.5 truncate text-[11px] text-[var(--muted-foreground)]" title={ROW_GROUP_LABELS[group]}>
              {ROW_GROUP_LABELS[group]}
            </p>
          </div>
        ))}
      </div>
      <ul className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-[var(--muted-foreground)]">
        {legendOrder
          .filter((key) => counts.get(key))
          .map((key) => (
            <li key={key} className="flex items-center gap-1.5">
              <span className={cn("size-2.5 rounded-[2px]", SLOT_STATE[key].segment)} aria-hidden />
              <span className="font-medium text-[var(--foreground)]">{counts.get(key)}</span> {SLOT_STATE[key].label.toLowerCase()}
            </li>
          ))}
      </ul>
    </div>
  );
}

/**
 * Document dropdown for a slot: the dossier's files, then (for a slot's
 * main picker) "Missing" and "Not applicable". The trigger shows the
 * current choice; `add` renders it as a quiet "Add another document" link.
 */
function DocumentPicker({
  slotLabel,
  files,
  value,
  allowStates,
  add,
  disabled,
  onChoose,
  children,
}: {
  slotLabel: string;
  files: DossierQueueFileDto[];
  value: string;
  allowStates?: boolean;
  add?: boolean;
  disabled?: boolean;
  onChoose: (value: string) => void;
  children: React.ReactNode;
}) {
  return (
    <Select value={value} onValueChange={onChoose} disabled={disabled}>
      <SelectTrigger
        aria-label={add ? `Add another document to ${slotLabel}` : `Document for ${slotLabel}`}
        className={cn(
          "text-left shadow-none",
          add
            ? "mt-1 h-7 w-auto justify-start gap-1 border-transparent bg-transparent px-2 text-xs hover:underline focus-visible:opacity-100 data-[state=open]:opacity-100 [@media(hover:hover)]:opacity-0 [@media(hover:hover)]:group-hover/slot:opacity-100 [&>svg:last-child]:hidden"
            : "h-8 gap-2 border-transparent bg-transparent px-2 hover:border-[var(--border)] data-[state=open]:border-[var(--ring)]"
        )}
      >
        <div className={cn("flex min-w-0 items-center gap-1 truncate", add && "text-[var(--brand-600)]")}>{children}</div>
      </SelectTrigger>
      <SelectContent className="max-w-md">
        <SelectGroup>
          <SelectLabel>Files in this dossier</SelectLabel>
          {files.map((file) => (
            <SelectItem
              key={file.versionId}
              value={fileValue(file.versionId)}
              description={[file.docNumber && `${file.docNumber}${file.revision ? ` rev ${file.revision}` : ""}`, file.title]
                .filter(Boolean)
                .join(" · ")}
            >
              {file.filename}
            </SelectItem>
          ))}
        </SelectGroup>
        {allowStates && (
          <>
            <SelectSeparator />
            <SelectItem value={MISSING} description="No document for this slot yet">
              Missing
            </SelectItem>
            <SelectItem value={NOT_APPLICABLE} description="Needs a reason">
              Not applicable
            </SelectItem>
          </>
        )}
      </SelectContent>
    </Select>
  );
}
