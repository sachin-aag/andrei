"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AlertTriangle, BadgeCheck, Check, CheckCircle2, ExternalLink, FileDiff, Loader2, Play, RotateCcw, ShieldCheck, Sparkles, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { DossierPatchButton, type FindingFixUpdate } from "@/components/dossier/dossier-patch-dialog";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import {
  dossierHref,
  FINDING_KIND_LABEL,
  findingKindLabel,
  type DossierCheckSummaryDto,
  type DossierCitationDto,
  type DossierFindingDto,
  type DossierFindingsDto,
  type DossierFindingState,
  snapshotName,
} from "@/lib/dossier/dto";
import { describeDocumentChange } from "@/lib/dossier/snapshot-diff";
import { activeMarkets, FRAMEWORK_LABEL, MARKET_LABEL, type Market } from "@/lib/dossier/frameworks";
import { parseStoredScope } from "@/lib/dossier/scope";

const SEVERITY: Record<DossierFindingDto["severity"], { label: string; chip: string; dot: string }> = {
  high: { label: "High", chip: "bg-red-600/10 text-red-700", dot: "bg-[var(--destructive)]" },
  medium: { label: "Medium", chip: "bg-amber-500/15 text-amber-800", dot: "bg-amber-400" },
  low: { label: "Low", chip: "bg-sky-600/10 text-sky-800", dot: "bg-sky-500" },
};

const STATE: Record<DossierFindingState, { label: string; chip: string }> = {
  open: { label: "Open", chip: "border border-[var(--border)] text-[var(--foreground)]" },
  confirmed: { label: "Confirmed", chip: "bg-[var(--brand-600)] text-white" },
  rejected: { label: "Rejected", chip: "bg-[var(--muted)] text-[var(--muted-foreground)] line-through decoration-1" },
  accepted_risk: { label: "Risk accepted", chip: "bg-green-700/10 text-green-800" },
};

type StateFilter = "open" | "reviewed" | "all";
type ChangeFilter = "new" | "reopened" | "still_open";

const formatDate = (iso: string) =>
  new Date(iso).toLocaleString("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });

export function DossierFindingsView({
  dossierId,
  canEdit,
  initial,
  initialCheck,
}: {
  dossierId: string;
  canEdit: boolean;
  initial: DossierFindingsDto;
  initialCheck: string | null;
}) {
  const router = useRouter();
  const [data, setData] = useState(initial);
  // Take newer server data after a refresh (new snapshot, scope change) instead of keeping the first render's.
  const [seenInitial, setSeenInitial] = useState(initial);
  if (seenInitial !== initial) {
    setSeenInitial(initial);
    setData(initial);
  }
  const [running, setRunning] = useState(false);
  const [label, setLabel] = useState("");
  const [check, setCheck] = useState<string | null>(initialCheck);
  const [stateFilter, setStateFilter] = useState<StateFilter>("all");
  const [changeFilter, setChangeFilter] = useState<ChangeFilter | null>(null);
  const [marketFilter, setMarketFilter] = useState<Market | null>(null);
  const [pending, setPending] = useState<string | null>(null);
  const [loadingSnapshot, setLoadingSnapshot] = useState(false);

  async function runChecks() {
    setRunning(true);
    try {
      const response = await fetch(`/api/dossiers/${dossierId}/snapshots`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ label }),
      });
      const body = (await response.json().catch(() => ({}))) as DossierFindingsDto & { error?: string; code?: string };
      if (response.status === 409 && body.code === "scope_not_confirmed") {
        // The page was loaded before a scope edit cleared the confirmation:
        // show the "confirm the scope" state instead of a bare error.
        setData((current) => ({ ...current, scopeConfirmed: false }));
        toast.error(body.error ?? "Confirm the scope again, then run the checks.", {
          action: { label: "Open Scope", onClick: () => router.push(dossierHref(dossierId, "scope")) },
        });
        return;
      }
      if (!response.ok) throw new Error(body.error ?? "The checks could not run");
      setData(body);
      setLabel("");
      setChangeFilter(null);
      router.replace(dossierHref(dossierId, "findings"), { scroll: false });
      router.refresh();
      const name = body.snapshot ? snapshotName(body.snapshot) : "";
      if (body.comparison) {
        const added = body.findings.filter((f) => f.change === "new" || f.change === "reopened").length;
        toast.success(
          `${name} frozen. Since ${snapshotName(body.comparison.previous)}: ${body.comparison.closed.length} closed, ${added} new, ${body.findings.length - added} still open.`
        );
      } else {
        toast.success(`Snapshot ${name} frozen: ${body.findings.length} findings`);
      }
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "The checks could not run");
    } finally {
      setRunning(false);
    }
  }

  async function openSnapshot(snapshotId: string) {
    setLoadingSnapshot(true);
    try {
      const latest = snapshotId === data.latestSnapshotId;
      const response = await fetch(`/api/dossiers/${dossierId}/findings${latest ? "" : `?snapshot=${snapshotId}`}`);
      const body = (await response.json().catch(() => ({}))) as DossierFindingsDto & { error?: string };
      if (!response.ok) throw new Error(body.error ?? "Could not open the snapshot");
      setData(body);
      setChangeFilter(null);
      router.replace(`${dossierHref(dossierId, "findings")}${latest ? "" : `?snapshot=${snapshotId}`}`, { scroll: false });
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not open the snapshot");
    } finally {
      setLoadingSnapshot(false);
    }
  }

  async function review(finding: DossierFindingDto, body: { action: string; note?: string; reviewerName?: string }) {
    setPending(finding.id);
    try {
      const query = data.snapshot ? `?snapshot=${data.snapshot.id}` : "";
      const response = await fetch(`/api/dossiers/${dossierId}/findings/${finding.id}${query}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const result = (await response.json().catch(() => ({}))) as DossierFindingsDto & { error?: string };
      if (!response.ok) throw new Error(result.error ?? "Could not save the review");
      setData(result);
      return true;
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not save the review");
      return false;
    } finally {
      setPending(null);
    }
  }

  const snapshot = data.snapshot;
  /** Markets the shown snapshot was checked for: findings carry a market tag only when there are two. */
  const markets = snapshot ? activeMarkets(parseStoredScope(snapshot.scope)) : [];
  const multiMarket = markets.length > 1;
  /** Earlier snapshots are a read-only record; reviews happen on the latest. */
  const isLatest = snapshot != null && snapshot.id === data.latestSnapshotId;
  const reviewed = (f: DossierFindingDto) => f.state !== "open";
  const visible = data.findings
    .filter((f) => !check || f.checkId === check)
    .filter((f) => !changeFilter || f.change === changeFilter)
    .filter((f) => (stateFilter === "all" ? true : stateFilter === "open" ? !reviewed(f) : reviewed(f)))
    .filter((f) => !marketFilter || f.markets.includes(marketFilter));
  const checksWithFindings = data.checks.filter((c) => c.findings > 0 || c.skipped || c.error);
  const openCount = data.findings.filter((f) => !reviewed(f)).length;

  return (
    <div className="mx-auto max-w-7xl space-y-6 px-6 py-6">
      <SnapshotBanner
        data={data}
        canEdit={canEdit}
        running={running}
        label={label}
        onLabel={setLabel}
        onRun={runChecks}
        dossierId={dossierId}
        loadingSnapshot={loadingSnapshot}
        onOpenSnapshot={openSnapshot}
        onAttested={() => snapshot && openSnapshot(snapshot.id)}
      />

      {snapshot && data.comparison && (
        <ChangeSummary
          dossierId={dossierId}
          data={data}
          changeFilter={changeFilter}
          onChangeFilter={(value) => setChangeFilter((current) => (current === value ? null : value))}
        />
      )}

      {snapshot && (
        <div className="grid gap-6 lg:grid-cols-[17rem_1fr]">
          <nav aria-label="Checks" className="space-y-1 lg:sticky lg:top-4 lg:self-start" data-testid="findings-checks">
            <CheckButton active={!check} onClick={() => setCheck(null)} label="All checks" count={data.findings.length} />
            {checksWithFindings.map((summary) => (
              <CheckButton
                key={summary.checkId}
                active={check === summary.checkId}
                onClick={() => setCheck(summary.checkId)}
                summary={summary}
              />
            ))}
            <p className="px-2 pt-3 text-xs text-[var(--muted-foreground)]">
              {data.checks.filter((c) => c.findings === 0 && !c.skipped && !c.error).length} checks ran with no findings:{" "}
              {data.checks
                .filter((c) => c.findings === 0 && !c.skipped && !c.error)
                .map((c) => c.checkId)
                .join(", ")}
              .
            </p>
          </nav>

          <section className="min-w-0 space-y-3" aria-label="Findings">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="text-base font-semibold">
                {check ? `${check} · ${data.checks.find((c) => c.checkId === check)?.label ?? ""}` : "All findings"}
                <span className="ml-2 font-normal text-[var(--muted-foreground)]">{visible.length} shown</span>
                {changeFilter && data.comparison && (
                  <button
                    type="button"
                    onClick={() => setChangeFilter(null)}
                    className="ml-2 inline-flex items-center gap-1 rounded-full bg-[var(--muted)] px-2 py-0.5 text-xs font-medium"
                    data-testid="change-filter-chip"
                  >
                    {CHANGE_LABEL[changeFilter]} since {snapshotName(data.comparison.previous)}
                    <X className="size-3" aria-label="Show all" />
                  </button>
                )}
              </h2>
              <div className="flex flex-wrap items-center gap-2">
              {multiMarket && (
                <div className="flex rounded-md border border-[var(--border)] p-0.5 text-xs" role="group" aria-label="Market" data-testid="market-filter">
                  {([null, ...markets] as (Market | null)[]).map((value) => (
                    <button
                      key={value ?? "all"}
                      type="button"
                      aria-pressed={marketFilter === value}
                      onClick={() => setMarketFilter(value)}
                      className={cn(
                        "rounded px-2.5 py-1 transition-colors",
                        marketFilter === value ? "bg-[var(--brand-600)] font-medium text-white" : "text-[var(--muted-foreground)] hover:text-[var(--foreground)]"
                      )}
                    >
                      {value ? MARKET_LABEL[value] : "All markets"}
                    </button>
                  ))}
                </div>
              )}
              <div className="flex rounded-md border border-[var(--border)] p-0.5 text-xs" role="group" aria-label="Show findings">
                {(
                  [
                    ["all", `All (${data.findings.length})`],
                    ["open", `To review (${openCount})`],
                    ["reviewed", `Reviewed (${data.findings.length - openCount})`],
                  ] as const
                ).map(([value, text]) => (
                  <button
                    key={value}
                    type="button"
                    aria-pressed={stateFilter === value}
                    onClick={() => setStateFilter(value)}
                    className={cn(
                      "rounded px-2.5 py-1 transition-colors",
                      stateFilter === value
                        ? "bg-[var(--brand-600)] font-medium text-white"
                        : "text-[var(--muted-foreground)] hover:text-[var(--foreground)]"
                    )}
                  >
                    {text}
                  </button>
                ))}
              </div>
              </div>
            </div>
            {check && <CheckNote summary={data.checks.find((c) => c.checkId === check) ?? null} />}
            {visible.length === 0 ? (
              <p className="rounded-lg border border-dashed border-[var(--border)] p-6 text-center text-sm text-[var(--muted-foreground)]">
                {stateFilter === "open" ? "Nothing left to review here." : "No findings match."}
              </p>
            ) : (
              visible.map((finding) => (
                <FindingCard
                  key={finding.id}
                  dossierId={dossierId}
                  finding={finding}
                  showMarket={multiMarket}
                  canEdit={canEdit && isLatest}
                  busy={pending === finding.id}
                  onReview={(body) => review(finding, body)}
                  onFixChange={(update) =>
                    setData((current) => ({
                      ...current,
                      findings: current.findings.map((f) => (f.id === finding.id ? { ...f, ...update } : f)),
                    }))
                  }
                />
              ))
            )}
          </section>
        </div>
      )}
    </div>
  );
}

function SnapshotBanner({
  data,
  canEdit,
  running,
  label,
  onLabel,
  onRun,
  dossierId,
  loadingSnapshot,
  onOpenSnapshot,
  onAttested,
}: {
  data: DossierFindingsDto;
  canEdit: boolean;
  running: boolean;
  label: string;
  onLabel: (value: string) => void;
  onRun: () => void;
  dossierId: string;
  loadingSnapshot: boolean;
  onOpenSnapshot: (snapshotId: string) => void;
  onAttested: () => void;
}) {
  const snapshot = data.snapshot;
  const failed = data.snapshots[0]?.status === "failed" ? data.snapshots[0] : null;
  const runningElsewhere = !running && data.snapshots[0]?.status === "running" ? data.snapshots[0] : null;
  const complete = data.snapshots.filter((s) => s.status === "complete");
  const latest = complete.find((s) => s.id === data.latestSnapshotId) ?? null;
  const viewingEarlier = snapshot != null && latest != null && snapshot.id !== latest.id;
  return (
    <section className="rounded-lg border border-[var(--border)] bg-[var(--card)] p-4" data-testid="snapshot-banner">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          {snapshot ? (
            <>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-base font-semibold" data-testid="snapshot-name">
                  {snapshotName(snapshot)}
                </h2>
                {complete.length > 1 && (
                  <Select value={snapshot.id} onValueChange={onOpenSnapshot} disabled={loadingSnapshot || running}>
                    <SelectTrigger className="h-7 w-auto gap-1.5 text-xs" aria-label="Open another snapshot" data-testid="snapshot-picker">
                      {loadingSnapshot && <Loader2 className="size-3 animate-spin" aria-hidden />}
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {complete.map((s) => (
                        <SelectItem key={s.id} value={s.id}>
                          {snapshotName(s)}
                          <span className="ml-2 text-[var(--muted-foreground)]">
                            {formatDate(s.createdAt)}
                            {s.id === data.latestSnapshotId ? " · latest" : ""}
                          </span>
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                )}
                {complete.length > 1 && (
                  <Link
                    href={`${dossierHref(dossierId, "snapshots")}?to=${snapshot.id}`}
                    className="text-xs font-medium text-[var(--brand-600)] hover:underline"
                    data-testid="snapshot-compare"
                  >
                    Compare with the previous snapshot
                  </Link>
                )}
              </div>
              <p className="mt-1 text-sm text-[var(--muted-foreground)]">
                Frozen {formatDate(snapshot.createdAt)}
                {snapshot.createdByName ? ` by ${snapshot.createdByName}` : ""} on {snapshot.fileCount} readable files. New uploads
                change the working dossier, never this snapshot.
              </p>
              <p className="mt-1 text-xs text-[var(--muted-foreground)]" data-testid="snapshot-versions">
                Rules {snapshot.ruleSetVersion} · catalogue {snapshot.catalogueVersion} · model {snapshot.modelId ?? "none (AI checks skipped)"}
              </p>
              <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs">
                <span className="flex items-center gap-2">
                  <span className="text-[var(--muted-foreground)]">Gap report</span>
                  <a className="font-medium text-[var(--brand-600)] hover:underline" href={`/api/dossiers/${dossierId}/export?format=pdf&snapshot=${snapshot.id}`}>
                    PDF
                  </a>
                  <a className="font-medium text-[var(--brand-600)] hover:underline" href={`/api/dossiers/${dossierId}/export?format=xlsx&snapshot=${snapshot.id}`}>
                    XLSX
                  </a>
                </span>
                <AttestationLine data={data} />
                {canEdit && !viewingEarlier && <AttestButton data={data} dossierId={dossierId} onAttested={onAttested} />}
              </div>
            </>
          ) : (
            <>
              <h2 className="text-base font-semibold">No checks run yet</h2>
              <p className="mt-1 max-w-2xl text-sm text-[var(--muted-foreground)]">
                Running the checks freezes a snapshot of the current documents and scope, then compares the documents
                with each other and with the scope. Each finding quotes the passages it rests on.
              </p>
            </>
          )}
        </div>
        {canEdit && (
          <form
            className="flex flex-wrap items-center gap-2"
            title={data.scopeConfirmed ? undefined : "Confirm the scope first"}
            onSubmit={(event) => {
              event.preventDefault();
              onRun();
            }}
          >
            <Input
              aria-label="Snapshot label"
              placeholder={snapshot ? `Label, e.g. "NB submission"` : `Label, e.g. "First gap review"`}
              value={label}
              onChange={(event) => onLabel(event.target.value)}
              className="h-9 w-56"
              maxLength={120}
            />
            <Button type="submit" disabled={running || !data.scopeConfirmed} data-testid="run-checks">
              {running ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <Play className="size-4" aria-hidden />}
              {running ? "Running checks…" : snapshot ? "Run checks again" : "Run checks"}
            </Button>
          </form>
        )}
      </div>
      {viewingEarlier && (
        <p className="mt-3 flex flex-wrap items-center gap-x-2 rounded-md bg-[var(--muted)] p-2 text-xs" data-testid="snapshot-earlier">
          <span>
            You are looking at an earlier snapshot. Its findings are a read-only record; review on the latest,{" "}
            {snapshotName(latest)}.
          </span>
          <button
            type="button"
            className="font-medium text-[var(--brand-700)] underline underline-offset-2"
            onClick={() => onOpenSnapshot(latest.id)}
          >
            Open {snapshotName(latest)}
          </button>
        </p>
      )}
      {snapshot && data.changedSinceSnapshot.length > 0 && (
        <div className="mt-3 rounded-md border border-amber-300 bg-amber-50 p-3 text-xs text-amber-950" data-testid="snapshot-stale">
          <p className="flex items-center gap-1.5 text-sm font-medium">
            <FileDiff className="size-4" aria-hidden />
            {data.changedSinceSnapshot.length} document{data.changedSinceSnapshot.length === 1 ? "" : "s"} changed since{" "}
            {snapshotName(snapshot)}
          </p>
          <p className="mt-0.5">
            These findings were raised before the change.{" "}
            {canEdit ? "Run the checks again to see" : "Once the checks run again, this page shows"} which findings the changes close
            and whether they raise new ones.
          </p>
          <ul className="mt-1.5 flex flex-wrap gap-x-4 gap-y-0.5">
            {data.changedSinceSnapshot.map((doc) => (
              <li key={doc.key}>{describeDocumentChange(doc)}</li>
            ))}
          </ul>
        </div>
      )}
      {canEdit && !data.scopeConfirmed && (
        <p className="mt-3 rounded-md bg-amber-50 p-2 text-xs text-amber-900" data-testid="checks-need-scope">
          The checks compare documents with the scope, so they run on a confirmed scope only.{" "}
          <Link href={dossierHref(dossierId, "scope")} className="font-medium underline">
            Confirm the scope
          </Link>{" "}
          first.
        </p>
      )}
      {runningElsewhere && (
        <p className="mt-3 text-xs text-[var(--muted-foreground)]">
          {snapshotName(runningElsewhere)} started {formatDate(runningElsewhere.createdAt)} and is still running. Reload
          the page in a minute to see it.
        </p>
      )}
      {data.unconfirmedFiles > 0 && (
        <p className="mt-3 rounded-md bg-amber-50 p-2 text-xs text-amber-900">
          {data.unconfirmedFiles} file{data.unconfirmedFiles === 1 ? " is" : "s are"} still waiting in the{" "}
          <Link href={dossierHref(dossierId, "queue")} className="font-medium underline">
            confirmation queue
          </Link>
          . Checks use the suggested slots for them until someone confirms.
        </p>
      )}
      {failed && (
        <p className="mt-3 rounded-md bg-red-50 p-2 text-xs text-red-800">
          {snapshotName(failed)} could not finish: {failed.error ?? "unknown error"}. Run the checks again.
        </p>
      )}
      {running && (
        <p className="mt-3 text-xs text-[var(--muted-foreground)]">
          Reading every current document and comparing them. A full dossier usually takes under a minute; later runs
          reuse what was already read.
        </p>
      )}
    </section>
  );
}

const CHANGE_LABEL: Record<ChangeFilter, string> = { new: "New", reopened: "Reopened", still_open: "Still open" };

/** The shown snapshot against the one before it: what the revisions closed, what is new, what carried over. */
function ChangeSummary({
  dossierId,
  data,
  changeFilter,
  onChangeFilter,
}: {
  dossierId: string;
  data: DossierFindingsDto;
  changeFilter: ChangeFilter | null;
  onChangeFilter: (value: ChangeFilter) => void;
}) {
  const [showClosed, setShowClosed] = useState(false);
  const comparison = data.comparison!;
  const snapshot = data.snapshot!;
  const count = (change: ChangeFilter) => data.findings.filter((f) => f.change === change).length;
  const previous = snapshotName(comparison.previous);
  const tiles: { key: ChangeFilter; value: number; hint: string; tone: string }[] = [
    { key: "new", value: count("new"), hint: `not raised in ${previous}`, tone: "text-[var(--brand-700)]" },
    { key: "reopened", value: count("reopened"), hint: "closed before, back again", tone: "text-red-700" },
    { key: "still_open", value: count("still_open"), hint: `carried over from ${previous}`, tone: "text-[var(--foreground)]" },
  ];
  const tileClass = (active: boolean, empty: boolean) =>
    cn(
      "rounded-md border px-3 py-2 text-left transition-colors",
      active ? "border-[var(--brand-600)] bg-[var(--brand-600)]/5" : "border-[var(--border)] hover:bg-[var(--muted)]",
      empty && "opacity-60"
    );
  return (
    <section className="rounded-lg border border-[var(--border)] bg-[var(--card)] p-4" data-testid="change-summary">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h2 className="text-sm font-semibold">
          What changed since {previous}
          <span className="ml-2 font-normal text-[var(--muted-foreground)]">
            {comparison.documents.length === 0
              ? "same documents"
              : comparison.documents.map(describeDocumentChange).join(" · ")}
          </span>
        </h2>
        <Link
          href={`${dossierHref(dossierId, "snapshots")}?from=${comparison.previous.id}&to=${snapshot.id}`}
          className="text-xs font-medium text-[var(--brand-600)] hover:underline"
        >
          Full comparison
        </Link>
      </div>
      <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
        <button
          type="button"
          aria-expanded={showClosed}
          disabled={comparison.closed.length === 0}
          onClick={() => setShowClosed((open) => !open)}
          className={tileClass(showClosed, comparison.closed.length === 0)}
          data-change="closed"
        >
          <span className="block text-2xl font-semibold tabular-nums text-green-700">{comparison.closed.length}</span>
          <span className="block text-sm font-medium">Closed</span>
          <span className="block text-xs text-[var(--muted-foreground)]">no longer raised</span>
        </button>
        {tiles.map((tile) => (
          <button
            key={tile.key}
            type="button"
            aria-pressed={changeFilter === tile.key}
            disabled={tile.value === 0}
            onClick={() => onChangeFilter(tile.key)}
            className={tileClass(changeFilter === tile.key, tile.value === 0)}
            data-change={tile.key}
          >
            <span className={cn("block text-2xl font-semibold tabular-nums", tile.value === 0 ? "text-[var(--muted-foreground)]" : tile.tone)}>
              {tile.value}
            </span>
            <span className="block text-sm font-medium">{CHANGE_LABEL[tile.key]}</span>
            <span className="block text-xs text-[var(--muted-foreground)]">{tile.hint}</span>
          </button>
        ))}
      </div>
      {showClosed && comparison.closed.length > 0 && (
        <ul className="mt-3 divide-y divide-[var(--border)] rounded-md border border-[var(--border)]" data-testid="change-closed">
          {comparison.closed.map((finding) => (
            <li key={finding.fingerprint} className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-0.5 px-3 py-2 text-sm">
              <span className="flex min-w-0 items-baseline gap-2">
                <CheckCircle2 className="size-3.5 shrink-0 translate-y-0.5 text-green-700" aria-hidden />
                <span className="shrink-0 text-xs font-medium text-[var(--muted-foreground)]">{finding.checkId}</span>
                <span className="min-w-0">{finding.title}</span>
              </span>
              <span className="text-xs text-[var(--muted-foreground)]">
                {finding.closedBy ? `Closed by ${finding.closedBy}` : "No longer raised"}
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function CheckButton({
  active,
  onClick,
  summary,
  label,
  count,
}: {
  active: boolean;
  onClick: () => void;
  summary?: DossierCheckSummaryDto;
  label?: string;
  count?: number;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      data-check={summary?.checkId}
      className={cn(
        "flex w-full items-start justify-between gap-2 rounded-md px-2 py-1.5 text-left text-sm transition-colors",
        active ? "bg-[var(--brand-600)]/10 text-[var(--foreground)]" : "hover:bg-[var(--muted)]"
      )}
    >
      <span className="min-w-0">
        {summary ? (
          <>
            <span className="font-medium">{summary.checkId}</span>{" "}
            <span className="text-[var(--muted-foreground)]">{summary.label}</span>
          </>
        ) : (
          <span className="font-medium">{label}</span>
        )}
      </span>
      {summary ? (
        summary.findings === 0 && (summary.error || summary.skipped) ? (
          <span className="shrink-0 text-xs text-[var(--muted-foreground)]" title={summary.error ?? summary.skipped ?? ""}>
            {summary.error ? "failed" : "skipped"}
          </span>
        ) : (
          <span className="flex shrink-0 items-center gap-1">
            {summary.error && (
              <span title={summary.error}>
                <AlertTriangle className="size-3.5 text-amber-600" aria-label="Partly failed" />
              </span>
            )}
            {(["high", "medium", "low"] as const)
              .filter((s) => summary.bySeverity[s] > 0)
              .map((s) => (
                <span key={s} className={cn("rounded-full px-1.5 text-xs font-medium", SEVERITY[s].chip)} title={`${SEVERITY[s].label} severity`}>
                  {summary.bySeverity[s]}
                </span>
              ))}
          </span>
        )
      ) : (
        <span className="shrink-0 text-xs text-[var(--muted-foreground)]">{count}</span>
      )}
    </button>
  );
}

function CheckNote({ summary }: { summary: DossierCheckSummaryDto | null }) {
  if (!summary || (!summary.skipped && !summary.error)) return null;
  return (
    <p className="rounded-md bg-[var(--muted)] p-2 text-xs text-[var(--muted-foreground)]">
      {summary.error
        ? summary.findings > 0
          ? `Part of this check failed: ${summary.error}`
          : `This check failed: ${summary.error}`
        : `This check did not run: ${summary.skipped}`}
    </p>
  );
}

function FindingCard({
  dossierId,
  finding,
  showMarket,
  canEdit,
  busy,
  onReview,
  onFixChange,
}: {
  dossierId: string;
  finding: DossierFindingDto;
  /** The snapshot covers two markets: tag a finding that applies to one only. */
  showMarket: boolean;
  canEdit: boolean;
  busy: boolean;
  onReview: (body: { action: string; note?: string; reviewerName?: string }) => Promise<boolean>;
  onFixChange: (update: FindingFixUpdate) => void;
}) {
  const [dialog, setDialog] = useState<"reject" | "accept_risk" | null>(null);
  const deviations = finding.citations.filter((c) => c.role === "deviation");
  const references = finding.citations.filter((c) => c.role !== "deviation");
  const severity = SEVERITY[finding.severity];
  const state = STATE[finding.state];
  return (
    <article
      className={cn(
        "rounded-lg border border-[var(--border)] bg-[var(--card)]",
        finding.state === "rejected" && "opacity-70"
      )}
      data-testid="finding-card"
      data-check={finding.checkId}
      data-state={finding.state}
    >
      <header className="flex flex-wrap items-start justify-between gap-3 border-b border-[var(--border)] px-4 py-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className={cn("inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 font-medium", severity.chip)}>
              <span className={cn("size-1.5 rounded-full", severity.dot)} aria-hidden />
              {severity.label}
            </span>
            <span
              className="rounded-full border border-[var(--border)] px-2 py-0.5 font-medium text-[var(--foreground)]"
              title={FINDING_KIND_LABEL[finding.kind]?.hint}
              data-testid="finding-kind"
              data-kind={finding.kind}
            >
              {findingKindLabel(finding.kind)}
            </span>
            {showMarket && finding.markets.length === 1 && (
              <span
                className="rounded-full bg-[var(--brand-600)]/10 px-2 py-0.5 font-semibold text-[var(--brand-700)]"
                title={`Applies to the ${MARKET_LABEL[finding.markets[0]!]} market only`}
                data-testid="finding-market"
                data-market={finding.markets[0]}
              >
                {MARKET_LABEL[finding.markets[0]!]} only
              </span>
            )}
            <span className="font-medium text-[var(--muted-foreground)]">
              {finding.checkId} · {finding.checkLabel}
            </span>
            {finding.method === "llm" && (
              <span className="inline-flex items-center gap-1 text-[var(--muted-foreground)]" title="An AI model read the passages; a rule compared them.">
                <Sparkles className="size-3" aria-hidden />
                AI-assisted
              </span>
            )}
            {finding.needsExpert && (
              <span className="inline-flex items-center gap-1 rounded-full bg-violet-600/10 px-2 py-0.5 font-medium text-violet-800">
                Needs expert review
              </span>
            )}
            {(finding.change === "new" || finding.change === "reopened") && (
              <span
                className={cn(
                  "rounded-full px-2 py-0.5 font-medium",
                  finding.change === "reopened" ? "bg-red-600/10 text-red-700" : "bg-[var(--brand-600)]/10 text-[var(--brand-700)]"
                )}
                data-testid="finding-change"
                title={finding.change === "reopened" ? "Verified in an earlier snapshot and raised again" : "Not raised in the previous snapshot"}
              >
                {finding.change === "reopened" ? "Reopened" : "New"}
              </span>
            )}
          </div>
          <h3 className="mt-1.5 text-sm font-semibold">{finding.title}</h3>
        </div>
        <span className={cn("shrink-0 rounded-full px-2.5 py-0.5 text-xs font-medium", state.chip)} data-testid="finding-state">
          {state.label}
        </span>
      </header>

      <div className="space-y-3 px-4 py-3 text-sm">
        <p>{finding.message}</p>
        {finding.referenceValue && (
          <p className="text-xs">
            <span className="text-[var(--muted-foreground)]">Reference value: </span>
            <span className="font-medium">{finding.referenceValue}</span>
          </p>
        )}
        {(deviations.length > 0 || references.length > 0) && (
          <div className={cn("grid gap-3", deviations.length > 0 && references.length > 0 && "md:grid-cols-2")}>
            {deviations.length > 0 && <Passages title="Where it differs" citations={deviations} tone="deviation" />}
            {references.length > 0 && <Passages title="Compared with" citations={references} tone="reference" />}
          </div>
        )}
        {finding.catalogueRefs.length > 0 && (
          <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[var(--muted-foreground)]">
            <span>Requirement</span>
            {finding.catalogueRefs.map((ref, index) => (
              <a
                key={ref.ref}
                href={ref.link || undefined}
                target="_blank"
                rel="noreferrer"
                title={ref.requirement ? `${ref.sourceRef}: ${ref.requirement}` : ref.id}
                className="inline-flex items-center gap-0.5 font-medium text-[var(--brand-600)] hover:underline"
              >
                {(index === 0 || finding.catalogueRefs[index - 1]!.framework !== ref.framework) &&
                  finding.catalogueRefs.some((r) => r.framework !== "ivdr") && (
                    <span className="mr-0.5 rounded bg-[var(--muted)] px-1 text-[10px] font-semibold text-[var(--muted-foreground)]" data-testid="requirement-framework">
                      {FRAMEWORK_LABEL[ref.framework]}
                    </span>
                  )}
                {ref.id}
                {ref.link && <ExternalLink className="size-3" aria-hidden />}
              </a>
            ))}
          </p>
        )}
        {finding.resolution && (
          <p className="rounded-md border border-[var(--brand-600)]/25 bg-[var(--brand-600)]/5 p-2 text-xs" data-testid="finding-resolution">
            <span className="text-[var(--muted-foreground)]">Decision: </span>
            <span className="font-medium">{finding.resolution.label}</span>
            <span className="text-[var(--muted-foreground)]">
              {" "}
              · {finding.resolution.byName} on {formatDate(finding.resolution.at)}
            </span>
          </p>
        )}
        {finding.state !== "open" && (finding.reviewerName || finding.reviewNote) && (
          <p className="rounded-md bg-[var(--muted)] p-2 text-xs" data-testid="finding-review">
            {state.label} by <span className="font-medium">{finding.reviewerName}</span>
            {finding.reviewedAt ? ` on ${formatDate(finding.reviewedAt)}` : ""}
            {finding.reviewNote ? `: ${finding.reviewNote}` : ""}
          </p>
        )}
      </div>

      {canEdit && (
        <footer className="flex flex-wrap items-center gap-2 border-t border-[var(--border)] px-4 py-2.5">
          {finding.state === "open" ? (
            <>
              <Button size="sm" disabled={busy} onClick={() => void onReview({ action: "confirm" })}>
                <Check className="size-3.5" aria-hidden />
                Confirm
              </Button>
              <Button size="sm" variant="outline" disabled={busy} onClick={() => setDialog("reject")}>
                <X className="size-3.5" aria-hidden />
                Reject
              </Button>
              <Button size="sm" variant="outline" disabled={busy} onClick={() => setDialog("accept_risk")}>
                <ShieldCheck className="size-3.5" aria-hidden />
                Accept risk
              </Button>
            </>
          ) : (
            <>
              {finding.state === "confirmed" && deviations.length > 0 && <DossierPatchButton dossierId={dossierId} finding={finding} onFixChange={onFixChange} />}
              {finding.fixVersionIds.length > 0 && (
                <Link
                  href={`${dossierHref(dossierId, "viewer")}?file=${finding.fixVersionIds[0]}`}
                  className="inline-flex items-center gap-1 rounded-full bg-[var(--brand-600)]/10 px-2.5 py-1 text-xs font-medium text-[var(--brand-600)] hover:underline"
                  data-testid="finding-fix-applied"
                >
                  <Check className="size-3" aria-hidden />
                  {finding.fixVersionIds.length === 1 ? "Fix applied · view" : `Fixes applied to ${finding.fixVersionIds.length} documents · view`}
                </Link>
              )}
              <Button size="sm" variant="ghost" disabled={busy} onClick={() => void onReview({ action: "reopen" })}>
                <RotateCcw className="size-3.5" aria-hidden />
                Reopen
              </Button>
            </>
          )}
          {busy && <Loader2 className="size-4 animate-spin text-[var(--muted-foreground)]" aria-hidden />}
        </footer>
      )}

      <ReviewDialog
        kind={dialog}
        finding={finding}
        onClose={() => setDialog(null)}
        onSubmit={async (body) => {
          const ok = await onReview(body);
          if (ok) setDialog(null);
        }}
      />
    </article>
  );
}

function Passages({ title, citations, tone }: { title: string; citations: DossierCitationDto[]; tone: "deviation" | "reference" }) {
  return (
    <div>
      <p className="mb-1.5 flex items-center gap-1 text-xs font-medium text-[var(--muted-foreground)]">
        {tone === "deviation" && <AlertTriangle className="size-3 text-amber-600" aria-hidden />}
        {title}
      </p>
      <ul className="space-y-2">
        {citations.map((citation, index) => (
          <li
            key={`${citation.versionId}-${index}`}
            className={cn(
              "rounded-md border-l-2 bg-[var(--muted)]/40 px-3 py-2",
              tone === "deviation" ? "border-amber-400" : "border-[var(--border)]"
            )}
            data-testid="finding-citation"
            data-role={citation.role}
          >
            <p className="text-xs text-[var(--muted-foreground)]">
              <span className="font-medium text-[var(--foreground)]">{citation.docNumber ?? citation.filename}</span>
              {citation.section ? ` · ${citation.section}` : ""}
              {citation.value ? (
                <>
                  {" · "}
                  <span className="font-medium text-[var(--foreground)]">{citation.value}</span>
                </>
              ) : null}
            </p>
            {citation.excerpt ? (
              <>
                <p className="mt-1 text-xs italic text-[var(--muted-foreground)]">Start of the section (the finding is about the section as a whole):</p>
                <blockquote className="mt-0.5 line-clamp-4 text-sm leading-snug text-[var(--muted-foreground)]" data-excerpt="true">
                  &ldquo;{citation.quote.split("\n").join(" · ")}&rdquo;
                </blockquote>
              </>
            ) : (
              <blockquote className="mt-1 text-sm leading-snug">&ldquo;{citation.quote}&rdquo;</blockquote>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}

function AttestationLine({ data }: { data: DossierFindingsDto }) {
  const attestation = data.attestations[0];
  if (!attestation) return null;
  return (
    <span className="flex items-center gap-1" data-testid="attestation-line" title={attestation.statement}>
      <BadgeCheck className={cn("size-3.5", data.attestationCurrent === false ? "text-amber-600" : "text-green-700")} aria-hidden />
      Attested as reviewed by {attestation.signerName}, {formatDate(attestation.signedAt)}
      {data.attestationCurrent === false && <span className="text-amber-700"> · reviews changed since</span>}
    </span>
  );
}

function AttestButton({ data, dossierId, onAttested }: { data: DossierFindingsDto; dossierId: string; onAttested: () => void }) {
  const [open, setOpen] = useState(false);
  const [password, setPassword] = useState("");
  const [saving, setSaving] = useState(false);
  const snapshot = data.snapshot!;
  const counts = { total: data.findings.length, open: 0, confirmed: 0, rejected: 0, accepted_risk: 0 };
  for (const finding of data.findings) counts[finding.state] += 1;
  const again = data.attestations.length > 0;
  if (again && data.attestationCurrent) return null;
  async function attest() {
    setSaving(true);
    try {
      const response = await fetch(`/api/dossiers/${dossierId}/snapshots/${snapshot.id}/attest`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password }),
      });
      const body = (await response.json().catch(() => ({}))) as { error?: string };
      if (!response.ok) throw new Error(body.error ?? "Could not attest the snapshot");
      toast.success(`${snapshotName(snapshot)} attested as reviewed`);
      setOpen(false);
      setPassword("");
      onAttested();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not attest the snapshot");
    } finally {
      setSaving(false);
    }
  }
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className="inline-flex items-center gap-1 font-medium text-[var(--brand-600)] hover:underline" data-testid="attest-open">
        <BadgeCheck className="size-3.5" aria-hidden />
        {again ? "Attest again" : "Attest as reviewed"}
      </button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <form
            onSubmit={(event) => {
              event.preventDefault();
              if (password) void attest();
            }}
          >
            <DialogHeader>
              <DialogTitle>Attest {snapshotName(snapshot)} as reviewed</DialogTitle>
              <DialogDescription>
                Your name, the time and what you attest are recorded in the audit trail, with a hash of the snapshot&apos;s files
                and every finding&apos;s review. Changing a review later shows the attestation as out of date.
              </DialogDescription>
            </DialogHeader>
            <div className="my-4 space-y-3 text-sm">
              <p className="rounded-md bg-[var(--muted)] p-3" data-testid="attest-statement">
                I reviewed {snapshotName(snapshot)} ({snapshot.fileCount} files): {counts.total} findings, {counts.confirmed} confirmed,{" "}
                {counts.rejected} rejected with a reason, {counts.accepted_risk} with the risk accepted
                {counts.open > 0 ? `, ${counts.open} not yet reviewed.` : ". Every finding has a decision."}
              </p>
              {counts.open > 0 && (
                <p className="flex items-start gap-1.5 text-amber-800">
                  <AlertTriangle className="mt-0.5 size-3.5 shrink-0" aria-hidden />
                  {counts.open} finding{counts.open === 1 ? " has" : "s have"} no decision yet. The attestation says so.
                </p>
              )}
              <div className="space-y-1.5">
                <Label htmlFor="attest-password">Your password</Label>
                <Input id="attest-password" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} />
              </div>
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={!password || saving} data-testid="attest-submit">
                {saving && <Loader2 className="size-4 animate-spin" aria-hidden />}
                Attest
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}

function ReviewDialog({
  kind,
  finding,
  onClose,
  onSubmit,
}: {
  kind: "reject" | "accept_risk" | null;
  finding: DossierFindingDto;
  onClose: () => void;
  onSubmit: (body: { action: string; note: string; reviewerName?: string }) => Promise<void>;
}) {
  const [note, setNote] = useState("");
  const [name, setName] = useState("");
  const [saving, setSaving] = useState(false);
  const accept = kind === "accept_risk";
  const valid = note.trim().length >= 5 && (!accept || name.trim().length >= 2);
  return (
    <Dialog open={kind != null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <form
          onSubmit={async (event) => {
            event.preventDefault();
            if (!kind || !valid) return;
            setSaving(true);
            await onSubmit({ action: kind, note: note.trim(), reviewerName: accept ? name.trim() : undefined });
            setSaving(false);
          }}
        >
          <DialogHeader>
            <DialogTitle>{accept ? "Accept this risk" : "Reject this finding"}</DialogTitle>
            <DialogDescription>
              {accept
                ? "The finding stays on record as a known, accepted gap. Name the person who accepts it and why."
                : "Say why the finding is wrong, so the next reviewer and the audit trail can see it."}
              {finding.needsExpert && " This check needs an expert's judgement."}
            </DialogDescription>
          </DialogHeader>
          <div className="my-4 space-y-3">
            {accept && (
              <div className="space-y-1.5">
                <Label htmlFor={`reviewer-${finding.id}`}>Accepted by</Label>
                <Input id={`reviewer-${finding.id}`} value={name} onChange={(e) => setName(e.target.value)} placeholder="Name and role" />
              </div>
            )}
            <div className="space-y-1.5">
              <Label htmlFor={`note-${finding.id}`}>{accept ? "Reason" : "Why it is wrong"}</Label>
              <Textarea id={`note-${finding.id}`} value={note} onChange={(e) => setNote(e.target.value)} rows={3} />
            </div>
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={!valid || saving}>
              {saving && <Loader2 className="size-4 animate-spin" aria-hidden />}
              {accept ? "Accept risk" : "Reject finding"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

