import Link from "next/link";
import { notFound } from "next/navigation";
import { CheckCircle2, Circle } from "lucide-react";
import { getCurrentUser } from "@/lib/auth/session";
import { dossierHref, snapshotName } from "@/lib/dossier/dto";
import { requireDossierAccess } from "@/lib/dossier/server/dossiers";
import { DossierReadiness } from "@/components/dossier/dossier-readiness";
import { attestationStillMatches } from "@/lib/dossier/server/attest";
import { loadOnboardingProgress } from "@/lib/dossier/server/progress";
import { loadDossierReport } from "@/lib/dossier/server/report";

export const dynamic = "force-dynamic";

export default async function DossierOverviewPage({
  params,
}: {
  params: Promise<{ dossierId: string }>;
}) {
  const { dossierId } = await params;
  const access = await requireDossierAccess(dossierId, await getCurrentUser());
  if (!access.ok) notFound();
  const progress = await loadOnboardingProgress(access.dossier);
  const report = progress.snapshot ? await loadDossierReport(access.dossier, undefined, { gspr: false }) : null;
  const attestationCurrent =
    report?.attestations[0] != null ? await attestationStillMatches(report.attestations[0], report.snapshot) : null;

  const steps = [
    {
      done: progress.fileCount > 0,
      title: "Upload the technical documentation",
      detail:
        progress.fileCount > 0
          ? `${progress.fileCount} file${progress.fileCount === 1 ? "" : "s"} uploaded${progress.unreadCount > 0 ? `, ${progress.unreadCount} could not be read` : ""}.`
          : "Drop the dossier folder or a zip. Folder paths are kept as a sorting clue.",
      href: dossierHref(dossierId, "documents"),
      cta: progress.fileCount > 0 ? "Open documents" : "Upload files",
    },
    {
      done: progress.scopeConfirmed,
      title: "Confirm the scope",
      detail: progress.fileCount > 0
          ? "Use Pre-fill from documents, then check the values. Basic UDI-DI, class and notified body become the reference for every check."
          : "Basic UDI-DI, class and rule, notified body and certificate. Upload first and these can be pre-filled from your documents.",
      href: dossierHref(dossierId, "scope"),
      cta: progress.scopeConfirmed ? "Review scope" : "Fill in scope",
    },
    {
      done: progress.fileCount > 0 && progress.queuedCount === 0 && progress.unclassifiedCount === 0,
      title: "Work the confirmation queue",
      detail:
        progress.fileCount === 0
          ? "Low-confidence, duplicate and conflicting files wait here for a person to confirm."
          : `${progress.queuedCount} assignment${progress.queuedCount === 1 ? "" : "s"} to confirm, ${progress.unclassifiedCount} unclassified file${progress.unclassifiedCount === 1 ? "" : "s"}.`,
      href: dossierHref(dossierId, "queue"),
      cta: "Open queue",
    },
    {
      done: progress.snapshot != null,
      title: "Run the checks",
      detail: progress.snapshot
        ? `${snapshotName(progress.snapshot)}: ${progress.snapshot.findings} finding${progress.snapshot.findings === 1 ? "" : "s"}, ${progress.snapshot.open} still to review.`
        : "Freezes a snapshot and compares the documents with each other and with the scope. Every finding quotes its passages.",
      href: dossierHref(dossierId, "findings"),
      cta: progress.snapshot ? "Open findings" : "Run checks",
    },
  ];

  return (
    <div className="mx-auto max-w-4xl space-y-10 px-6 py-8">
      {report && <DossierReadiness report={report} attestationCurrent={attestationCurrent} />}
      <div>
        <h2 className="text-base font-semibold">Onboarding</h2>
        <p className="mt-1 text-sm text-[var(--muted-foreground)]">
          Files first, then the scope (pre-filled from them), then a person confirms how they were sorted. The checks
          then run on a frozen snapshot.
        </p>
        <ol className="mt-6 space-y-3" data-testid="dossier-onboarding-steps">
          {steps.map((step, index) => (
            <li
              key={step.title}
              className="flex items-start gap-3 rounded-lg border border-[var(--border)] bg-[var(--card)] p-4"
            >
              {step.done ? (
                <CheckCircle2 className="mt-0.5 size-5 shrink-0 text-[var(--success,#15803d)]" aria-label="Done" />
              ) : (
                <Circle className="mt-0.5 size-5 shrink-0 text-[var(--muted-foreground)]" aria-label="To do" />
              )}
              <div className="min-w-0 flex-1">
                <p className="text-sm font-medium">
                  {index + 1}. {step.title}
                </p>
                <p className="mt-1 text-sm text-[var(--muted-foreground)]">{step.detail}</p>
              </div>
              <Link
                href={step.href}
                className="shrink-0 text-sm font-medium text-[var(--brand-600)] hover:underline"
              >
                {step.cta}
              </Link>
            </li>
          ))}
        </ol>
      </div>
    </div>
  );
}
