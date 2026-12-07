"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AlertTriangle, ArrowRight, CheckCircle2, CircleDot, Loader2, RotateCcw, Sparkle, Sparkles } from "lucide-react";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { cn } from "@/lib/utils";
import { dossierHref, snapshotName } from "@/lib/dossier/dto";
import type { SnapshotDiffView, SnapshotRef } from "@/lib/dossier/server/snapshot-diff";
import type { DiffFinding } from "@/lib/dossier/snapshot-diff";
import type { DiffSummary } from "@/lib/dossier/diff-summary";

const SEVERITY_DOT: Record<string, string> = {
  high: "bg-[var(--destructive)]",
  medium: "bg-amber-400",
  low: "bg-sky-500",
};

const formatDate = (iso: string) =>
  new Date(iso).toLocaleString("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });

export function DossierSnapshotsView({ dossierId, view }: { dossierId: string; view: SnapshotDiffView }) {
  const router = useRouter();
  const { snapshots, from, to, diff } = view;
  const go = (next: { from?: string; to?: string }) => {
    const params = new URLSearchParams();
    const toId = next.to ?? to?.id;
    const fromId = next.from ?? (next.to ? undefined : from?.id);
    if (fromId) params.set("from", fromId);
    if (toId) params.set("to", toId);
    router.push(`${dossierHref(dossierId, "snapshots")}?${params.toString()}`);
  };

  if (snapshots.length < 2 || !from || !to || !diff) {
    return (
      <div className="mx-auto max-w-3xl px-6 py-10">
        <h2 className="text-base font-semibold">Compare snapshots</h2>
        <p className="mt-2 text-sm text-[var(--muted-foreground)]">
          {snapshots.length === 0
            ? "No snapshot yet. Run the checks on the Findings tab to freeze the first one."
            : "One snapshot so far. Upload revised files on the Documents tab (they attach as new revisions of the same documents), then run the checks again. This page then shows which findings the revisions closed, which are still open and what is new."}
        </p>
        <div className="mt-4 flex gap-4 text-sm font-medium">
          <Link href={dossierHref(dossierId, "documents")} className="text-[var(--brand-600)] hover:underline">
            Upload revised files
          </Link>
          <Link href={dossierHref(dossierId, "findings")} className="text-[var(--brand-600)] hover:underline">
            Open findings
          </Link>
        </div>
      </div>
    );
  }

  const earlier = snapshots.filter((s) => s.seq < to.seq);
  return (
    <div className="mx-auto max-w-6xl space-y-8 px-6 py-6" data-testid="snapshot-diff">
      <section>
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <h2 className="mr-2 text-base font-semibold">Compare</h2>
          <SnapshotSelect value={from} options={earlier} onChange={(id) => go({ from: id })} label="Earlier snapshot" />
          <ArrowRight className="size-4 text-[var(--muted-foreground)]" aria-hidden />
          <SnapshotSelect value={to} options={snapshots.slice(1)} onChange={(id) => go({ to: id })} label="Later snapshot" />
        </div>
        <p className="mt-1 text-sm text-[var(--muted-foreground)]">
          Findings are matched by what they are about (check, field, subject, documents), never by their values, so a
          corrected value closes the finding and a new wrong value is a new one.
        </p>

        <ChangeSummary dossierId={dossierId} fromId={from.id} toId={to.id} />

        <div className="mt-5 grid grid-cols-2 gap-px overflow-hidden rounded-lg border border-[var(--border)] bg-[var(--border)] sm:grid-cols-4" data-testid="diff-counts">
          <Count label="Verified" hint="closed by the revisions" value={diff.verified.length} tone="good" />
          <Count label="Still open" hint={`carried over from ${snapshotName(from)}`} value={diff.stillOpen.length} tone="neutral" />
          <Count label="New" hint={`first raised in ${snapshotName(to)}`} value={diff.added.length} tone="warn" />
          <Count label="Reopened" hint="verified before, back again" value={diff.reopened.length} tone="bad" />
        </div>
      </section>

      {diff.significantChange.length > 0 && (
        <section className="rounded-lg border border-amber-300 bg-amber-50 p-4 text-sm text-amber-950" data-testid="diff-significant-change">
          <p className="flex items-center gap-2 font-medium">
            <AlertTriangle className="size-4" aria-hidden />
            Legacy device: check whether these revisions are a significant change
          </p>
          <ul className="mt-2 space-y-1">
            {diff.significantChange.map((item) => (
              <li key={item.docNumber ?? item.title}>
                <span className="font-medium">{item.docNumber ?? item.title}</span> {item.reason}
              </li>
            ))}
          </ul>
        </section>
      )}

      <div className="grid gap-8 lg:grid-cols-[1fr_20rem]">
        <div className="min-w-0 space-y-8">
          {diff.reopened.length > 0 && (
            <FindingList
              title="Reopened"
              icon={<RotateCcw className="size-4 text-red-700" aria-hidden />}
              findings={diff.reopened}
              dossierId={dossierId}
              testId="diff-reopened"
            />
          )}
          <FindingList
            title="New"
            icon={<Sparkle className="size-4 text-[var(--brand-600)]" aria-hidden />}
            findings={diff.added}
            dossierId={dossierId}
            empty="Nothing new."
            testId="diff-new"
          />
          <section data-testid="diff-verified">
            <h3 className="flex items-center gap-2 text-sm font-semibold">
              <CheckCircle2 className="size-4 text-green-700" aria-hidden />
              Verified <span className="font-normal text-[var(--muted-foreground)]">{diff.verified.length}</span>
            </h3>
            {diff.verified.length === 0 ? (
              <p className="mt-2 text-sm text-[var(--muted-foreground)]">No finding was closed.</p>
            ) : (
              <ul className="mt-2 divide-y divide-[var(--border)] rounded-lg border border-[var(--border)] bg-[var(--card)]">
                {diff.verified.map(({ finding, closedBy }) => (
                  <li key={finding.fingerprint} className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 px-3 py-2 text-sm">
                    <FindingLine finding={finding} muted />
                    <span className="text-xs text-[var(--muted-foreground)]">
                      {closedBy.length > 0
                        ? `Closed by ${closedBy.map((c) => `${c.docNumber} ${c.fromRevision ? `rev ${c.fromRevision} → ` : ""}rev ${c.toRevision ?? "?"}`).join(", ")}`
                        : "No longer raised"}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </section>
          <details className="group" data-testid="diff-still-open">
            <summary className="flex cursor-pointer list-none items-center gap-2 text-sm font-semibold">
              <CircleDot className="size-4 text-[var(--muted-foreground)]" aria-hidden />
              Still open <span className="font-normal text-[var(--muted-foreground)]">{diff.stillOpen.length}</span>
              <span className="text-xs font-normal text-[var(--brand-600)] group-open:hidden">Show</span>
            </summary>
            <ul className="mt-2 divide-y divide-[var(--border)] rounded-lg border border-[var(--border)] bg-[var(--card)]">
              {diff.stillOpen.map(({ finding }) => (
                <li key={finding.fingerprint} className="px-3 py-2 text-sm">
                  <FindingLine finding={finding} />
                </li>
              ))}
            </ul>
          </details>
          {diff.noLongerRaised.length > 0 && (
            <section>
              <h3 className="text-sm font-semibold">
                No longer raised <span className="font-normal text-[var(--muted-foreground)]">(rejected as wrong in {snapshotName(from)})</span>
              </h3>
              <ul className="mt-2 space-y-1 text-sm text-[var(--muted-foreground)]">
                {diff.noLongerRaised.map((finding) => (
                  <li key={finding.fingerprint}>
                    <FindingLine finding={finding} muted />
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>

        <aside className="space-y-6">
          <section data-testid="diff-documents">
            <h3 className="text-sm font-semibold">Documents changed</h3>
            {diff.documents.length === 0 ? (
              <p className="mt-2 text-sm text-[var(--muted-foreground)]">Same files in both snapshots.</p>
            ) : (
              <ul className="mt-2 space-y-2 text-sm">
                {diff.documents.map((doc) => (
                  <li key={doc.key} className="rounded-md border border-[var(--border)] bg-[var(--card)] px-3 py-2">
                    <p className="font-medium">
                      {doc.docNumber ?? doc.to?.filename ?? doc.from?.filename}
                      <span className="ml-2 text-xs font-normal text-[var(--muted-foreground)]">{doc.change}</span>
                    </p>
                    {doc.title && <p className="text-xs text-[var(--muted-foreground)]">{doc.title}</p>}
                    {doc.change === "revised" && (
                      <p className="mt-0.5 text-xs">
                        rev {doc.from?.revision ?? "?"} → <span className="font-medium">rev {doc.to?.revision ?? "?"}</span>
                      </p>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </section>
          <section data-testid="diff-scope">
            <h3 className="text-sm font-semibold">Scope changes</h3>
            {diff.scopeChanges.length === 0 ? (
              <p className="mt-2 text-sm text-[var(--muted-foreground)]">The same confirmed scope.</p>
            ) : (
              <dl className="mt-2 space-y-2 text-sm">
                {diff.scopeChanges.map((change) => (
                  <div key={change.field}>
                    <dt className="text-xs text-[var(--muted-foreground)]">{change.label}</dt>
                    <dd>
                      <span className="text-[var(--muted-foreground)] line-through">{change.from}</span> {change.to}
                    </dd>
                  </div>
                ))}
              </dl>
            )}
          </section>
          <section>
            <h3 className="text-sm font-semibold">All snapshots</h3>
            <ol className="mt-2 space-y-1 text-sm">
              {[...snapshots].reverse().map((s) => (
                <li key={s.id} className="flex items-baseline justify-between gap-2">
                  <Link href={`${dossierHref(dossierId, "findings")}?snapshot=${s.id}`} className="font-medium hover:underline">
                    {snapshotName(s)}
                  </Link>
                  <span className="text-xs text-[var(--muted-foreground)]">
                    {s.findings} findings · {formatDate(s.createdAt)}
                  </span>
                </li>
              ))}
            </ol>
          </section>
        </aside>
      </div>
    </div>
  );
}

function SnapshotSelect({
  value,
  options,
  onChange,
  label,
}: {
  value: SnapshotRef;
  options: SnapshotRef[];
  onChange: (id: string) => void;
  label: string;
}) {
  return (
    <Select value={value.id} onValueChange={onChange}>
      <SelectTrigger className="h-8 w-auto gap-1.5 text-sm" aria-label={label}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {options.map((s) => (
          <SelectItem key={s.id} value={s.id}>
            {snapshotName(s)}
            <span className="ml-2 text-[var(--muted-foreground)]">{formatDate(s.createdAt)}</span>
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

function Count({ label, hint, value, tone }: { label: string; hint: string; value: number; tone: "good" | "neutral" | "warn" | "bad" }) {
  return (
    <div className="bg-[var(--card)] px-4 py-3" data-count={label}>
      <p
        className={cn(
          "text-3xl font-semibold tabular-nums",
          tone === "good" && "text-green-700",
          tone === "warn" && "text-[var(--brand-700)]",
          tone === "bad" && (value > 0 ? "text-red-700" : "text-[var(--muted-foreground)]"),
          tone === "neutral" && "text-[var(--foreground)]"
        )}
      >
        {value}
      </p>
      <p className="text-sm font-medium">{label}</p>
      <p className="text-xs text-[var(--muted-foreground)]">{hint}</p>
    </div>
  );
}

function FindingLine({ finding, muted }: { finding: DiffFinding; muted?: boolean }) {
  return (
    <span className={cn("flex min-w-0 items-baseline gap-2", muted && "text-[var(--muted-foreground)]")}>
      <span className={cn("size-1.5 shrink-0 translate-y-[-2px] rounded-full", SEVERITY_DOT[finding.severity] ?? "bg-[var(--muted-foreground)]")} aria-hidden />
      <span className="shrink-0 text-xs font-medium text-[var(--muted-foreground)]">{finding.checkId}</span>
      <span className="min-w-0">{finding.title}</span>
    </span>
  );
}

function FindingList({
  title,
  icon,
  findings,
  dossierId,
  empty,
  testId,
}: {
  title: string;
  icon: React.ReactNode;
  findings: DiffFinding[];
  dossierId: string;
  empty?: string;
  testId: string;
}) {
  return (
    <section data-testid={testId}>
      <h3 className="flex items-center gap-2 text-sm font-semibold">
        {icon}
        {title} <span className="font-normal text-[var(--muted-foreground)]">{findings.length}</span>
      </h3>
      {findings.length === 0 ? (
        <p className="mt-2 text-sm text-[var(--muted-foreground)]">{empty}</p>
      ) : (
        <ul className="mt-2 divide-y divide-[var(--border)] rounded-lg border border-[var(--border)] bg-[var(--card)]">
          {findings.map((finding) => (
            <li key={finding.fingerprint} className="flex items-baseline justify-between gap-3 px-3 py-2 text-sm">
              <FindingLine finding={finding} />
              <Link
                href={`${dossierHref(dossierId, "findings")}?check=${finding.checkId}`}
                className="shrink-0 text-xs font-medium text-[var(--brand-600)] hover:underline"
              >
                Open
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/** "What changed": the model's plain-language summary of the diff (rule-written without a model), loaded after the page. */
function ChangeSummary({ dossierId, fromId, toId }: { dossierId: string; fromId: string; toId: string }) {
  const key = `${fromId}:${toId}`;
  const [result, setResult] = useState<{ key: string; summary: DiffSummary | null; failed: boolean } | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    const params = new URLSearchParams({ from: fromId, to: toId });
    fetch(`/api/dossiers/${dossierId}/snapshots/summary?${params.toString()}`, { signal: controller.signal })
      .then(async (response) => {
        const body = (await response.json().catch(() => ({}))) as { summary?: DiffSummary };
        setResult({ key, summary: response.ok ? (body.summary ?? null) : null, failed: !response.ok });
      })
      .catch((error: unknown) => {
        if ((error as Error)?.name !== "AbortError") setResult({ key, summary: null, failed: true });
      });
    return () => controller.abort();
  }, [dossierId, fromId, toId, key]);

  const current = result?.key === key ? result : null;
  return (
    <div className="mt-4 rounded-lg border border-[var(--border)] bg-[var(--card)] p-4" data-testid="diff-summary" aria-live="polite">
      <p className="flex items-center gap-2 text-sm font-semibold">
        <Sparkles className="size-4 text-[var(--brand-600)]" aria-hidden />
        What changed
        {current?.summary && (
          <span className="text-xs font-normal text-[var(--muted-foreground)]">{current.summary.source === "ai" ? "AI summary of the facts below" : "Summary of the facts below"}</span>
        )}
      </p>
      {!current ? (
        <p className="mt-2 flex items-center gap-2 text-sm text-[var(--muted-foreground)]">
          <Loader2 className="size-3.5 animate-spin" aria-hidden />
          Summarising the changes…
        </p>
      ) : current.summary ? (
        <>
          <p className="mt-2 text-sm" data-testid="diff-summary-headline">
            {current.summary.headline}
          </p>
          {current.summary.points.length > 0 && (
            <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-[var(--muted-foreground)]">
              {current.summary.points.map((point) => (
                <li key={point}>{point}</li>
              ))}
            </ul>
          )}
        </>
      ) : (
        <p className="mt-2 text-sm text-[var(--muted-foreground)]">The summary could not be made. The counts and lists below are complete.</p>
      )}
    </div>
  );
}
