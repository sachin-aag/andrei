import Link from "next/link";
import { BadgeCheck, Download, FileSpreadsheet, ScrollText } from "lucide-react";
import { slotDisplayLabel } from "@/lib/dossier/catalogue/slots";
import { cn } from "@/lib/utils";
import { dossierHref, snapshotName } from "@/lib/dossier/dto";
import type { ReadinessArea } from "@/lib/dossier/readiness";
import type { DossierReportData } from "@/lib/dossier/server/report";

const STATUS: Record<ReadinessArea["status"], { label: string; chip: string; bar: string }> = {
  gaps: { label: "Gaps", chip: "bg-red-600/10 text-red-700", bar: "bg-[var(--destructive)]" },
  to_review: { label: "To review", chip: "bg-amber-500/15 text-amber-800", bar: "bg-amber-400" },
  ready: { label: "No open gaps", chip: "bg-green-700/10 text-green-800", bar: "bg-green-600" },
  empty: { label: "Nothing here", chip: "text-[var(--muted-foreground)]", bar: "bg-[var(--muted)]" },
};

/** NB-readiness by Annex II / III area, with the report downloads. Server component. */
export function DossierReadiness({ report, attestationCurrent }: { report: DossierReportData; attestationCurrent: boolean | null }) {
  const { snapshot } = report;
  const attestation = report.attestations[0] ?? null;
  const exportHref = (format: "xlsx") => `/api/dossiers/${report.dossier.id}/export?format=${format}&snapshot=${snapshot.id}`;
  return (
    <section className="rounded-lg border border-[var(--border)] bg-[var(--card)]" data-testid="dossier-readiness">
      <header className="flex flex-wrap items-start justify-between gap-3 border-b border-[var(--border)] px-4 py-3">
        <div>
          <h2 className="text-base font-semibold">{report.readinessViews.map((v) => v.title).join(" · ") || "Readiness"}</h2>
          <p className="mt-0.5 text-sm text-[var(--muted-foreground)]">
            From {snapshotName(snapshot)} ({snapshot.fileCount} readable files). Per area of the technical documentation, no single
            score.
          </p>
          <p className="mt-1 flex items-center gap-1.5 text-xs" data-testid="dossier-attestation-status">
            {attestation ? (
              <>
                <BadgeCheck className={cn("size-3.5", attestationCurrent === false ? "text-amber-600" : "text-green-700")} aria-hidden />
                Attested as reviewed by {attestation.signerName} on {new Date(attestation.signedAt).toLocaleDateString("en-GB")}
                {attestationCurrent === false && " (reviews changed since; attest again)"}
              </>
            ) : (
              <span className="text-[var(--muted-foreground)]">
                Not attested yet.{" "}
                <Link href={dossierHref(report.dossier.id, "findings")} className="font-medium text-[var(--brand-600)] hover:underline">
                  Review and attest on Findings
                </Link>
              </span>
            )}
          </p>
        </div>
        <div className="flex flex-wrap gap-2 text-sm">
          <a href={exportHref("xlsx")} className="inline-flex items-center gap-1.5 rounded-md border border-[var(--border)] px-2.5 py-1.5 font-medium hover:bg-[var(--muted)]" data-testid="export-xlsx">
            <FileSpreadsheet className="size-4" aria-hidden />
            Workbook (XLSX)
          </a>
          <a href={`/api/dossiers/${report.dossier.id}/audit`} className="inline-flex items-center gap-1.5 rounded-md border border-[var(--border)] px-2.5 py-1.5 font-medium hover:bg-[var(--muted)]" data-testid="export-audit">
            <ScrollText className="size-4" aria-hidden />
            Audit trail
            <Download className="size-3.5 text-[var(--muted-foreground)]" aria-hidden />
          </a>
        </div>
      </header>
      {report.readinessViews.map((view) => (
      <div key={view.market} data-testid={`readiness-${view.market}`}>
      {report.readinessViews.length > 1 && (
        <h3 className="border-b border-[var(--border)] bg-[var(--muted)]/30 px-4 py-2 text-sm font-semibold">{view.title}</h3>
      )}
      <ul className="divide-y divide-[var(--border)]">
        {view.areas
          .filter((area) => area.status !== "empty")
          .map((area) => {
            const status = STATUS[area.status];
            const slotTotal = area.slots.present + area.slots.missing + area.slots.queued;
            return (
              <li key={area.key} className="grid gap-x-4 gap-y-1 px-4 py-3 sm:grid-cols-[6.5rem_1fr_auto]" data-area={area.key} data-status={area.status}>
                <span className="text-xs font-medium text-[var(--muted-foreground)] sm:pt-0.5">{area.ref}</span>
                <div className="min-w-0">
                  <p className="text-sm font-medium">{area.label}</p>
                  {slotTotal > 0 && (
                    <div className="mt-1.5 flex max-w-xs gap-0.5" aria-label={`${area.slots.present} of ${slotTotal} documents present`}>
                      {Array.from({ length: slotTotal }, (_, i) => (
                        <span
                          key={i}
                          className={cn(
                            "h-1.5 flex-1 rounded-full",
                            i < area.slots.present ? "bg-[var(--brand-600)]" : i < area.slots.present + area.slots.queued ? "bg-[var(--brand-600)]/40" : "bg-[var(--destructive)]/70"
                          )}
                        />
                      ))}
                    </div>
                  )}
                  <p className="mt-1 text-xs text-[var(--muted-foreground)]">
                    {area.slots.present} of {slotTotal} documents present
                    {area.slots.notApplicable > 0 && `, ${area.slots.notApplicable} not applicable`}
                    {area.slots.missingKeys.length > 0 && (
                      <span className="text-[var(--destructive)]">
                        . Missing: {area.slots.missingKeys.map((key) => slotDisplayLabel(key)).join(", ")}
                      </span>
                    )}
                  </p>
                </div>
                <div className="flex items-start gap-2 sm:justify-end">
                  {(["high", "medium", "low"] as const)
                    .filter((s) => area.open[s] > 0)
                    .map((s) => (
                      <span
                        key={s}
                        className={cn(
                          "rounded-full px-1.5 text-xs font-medium",
                          s === "high" ? "bg-red-600/10 text-red-700" : s === "medium" ? "bg-amber-500/15 text-amber-800" : "bg-sky-600/10 text-sky-800"
                        )}
                        title={`${area.open[s]} open ${s}-severity findings`}
                      >
                        {area.open[s]}
                      </span>
                    ))}
                  <span className={cn("rounded-full px-2 py-0.5 text-xs font-medium", status.chip)}>{status.label}</span>
                </div>
              </li>
            );
          })}
      </ul>
      </div>
      ))}
    </section>
  );
}
