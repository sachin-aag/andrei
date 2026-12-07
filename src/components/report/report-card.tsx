import type { ComponentProps, ReactNode } from "react";
import Link from "next/link";
import { ArrowRight, FileText } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { StatusBadge } from "@/components/report/status-badge";
import { formatCalendarDate, formatDate } from "@/lib/utils";
import type { DocumentType, ReportStatus } from "@/db/schema";
import { documentTypeShortLabel } from "@/lib/document-types";
import { demoTemplateTitleFromMetadata } from "@/lib/document-templates";
import { bioMetadata } from "@/types/report";

function untitledFallback(documentType: DocumentType | undefined): string {
  switch (documentType) {
    case "design_verification":
    case "mechanical_design_verification":
      return "Untitled design verification";
    case "generic_document":
      return "Untitled document";
    case "quality_risk_assessment":
      return "Untitled quality risk assessment";
    case "biocompatibility_assessment":
      return "Untitled biocompatibility assessment";
    case "equipment_lifecycle_report":
      return "Untitled equipment lifecycle report";
    case "vendor_qualification":
      return "Untitled vendor qualification";
    case "qualification_summary_report":
      return "Untitled qualification summary report";
    case "cleaning_verification_protocol":
      return "Untitled cleaning validation protocol";
    case "failure_investigation_report":
      return "Untitled DS investigation";
    case "investigation_report":
    case undefined:
      return "Untitled deviation";
    default: {
      const exhaustive: never = documentType;
      return exhaustive;
    }
  }
}

/**
 * Home-list Open links used to default-prefetch every `/edit` (full section
 * bundle + auth). On MJ that fired seven ELR/QSR RSC renders at once and
 * left the report the engineer actually opened on "Loading report…".
 */
function WorkspaceLink({
  href,
  className,
  children,
  ...rest
}: {
  href: string;
  className?: string;
  children: ReactNode;
} & Omit<
  ComponentProps<typeof Link>,
  "href" | "prefetch" | "transitionTypes"
>) {
  return (
    <Link
      href={href}
      prefetch={false}
      transitionTypes={["nav-forward"]}
      {...rest}
      className={className}
    >
      {children}
    </Link>
  );
}

export type ReportCardData = {
  id: string;
  documentNo: string;
  documentType?: DocumentType;
  date: Date;
  status: string;
  authorId: string;
  assignedManagerId: string | null;
  assignedManagerIds?: string[];
  updatedAt: Date;
  metadata?: Record<string, unknown> | null;
};

export function ReportCard({
  report,
  href,
  authorName,
  managerNames,
  openLabel = "Open",
  displayTitle,
  trailingAction,
}: {
  report: ReportCardData;
  href: string;
  authorName: string | undefined;
  managerNames: string[];
  openLabel?: string;
  displayTitle?: string;
  trailingAction?: ReactNode;
}) {
  const title =
    displayTitle ??
    (report.documentNo ||
      (report.documentType === "biocompatibility_assessment"
        ? bioMetadata({ metadata: report.metadata ?? {} }).deviceName ||
          untitledFallback(report.documentType)
        : untitledFallback(report.documentType)));
  const typeLabel =
    demoTemplateTitleFromMetadata(report.metadata) ??
    (report.documentType
      ? documentTypeShortLabel(report.documentType)
      : "Investigation");
  const managerLabel = managerNames.length === 1 ? "Manager" : "Managers";

  return (
    <Card className="p-5 transition-colors hover:border-[var(--brand-500)]">
      <div className="group flex items-start justify-between gap-4">
        <div className="flex min-w-0 flex-1 items-start gap-3">
          <WorkspaceLink
            href={href}
            className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-[var(--brand-700)]"
          >
            <FileText className="size-5 text-[var(--brand-200)]" />
          </WorkspaceLink>
          <div className="min-w-0 flex-1">
            <div className="mb-1 flex min-w-0 flex-wrap items-center gap-2">
              <WorkspaceLink
                href={href}
                className="flex min-w-0 items-center gap-2"
              >
                <h3 className="truncate font-semibold">{title}</h3>
                <StatusBadge status={report.status as ReportStatus} />
              </WorkspaceLink>
            </div>
            <WorkspaceLink
              href={href}
              className="text-xs text-[var(--muted-foreground)] hover:text-[var(--foreground)]"
            >
              <div className="flex flex-wrap items-center gap-3">
                <span>{typeLabel}</span>
                <span>·</span>
                <span>Date: {formatCalendarDate(report.date)}</span>
                <span>·</span>
                <span>Author: {authorName ?? "—"}</span>
                {managerNames.length > 0 && (
                  <>
                    <span>·</span>
                    <span>
                      {managerLabel}: {managerNames.join(", ")}
                    </span>
                  </>
                )}
                <span>·</span>
                <span>Updated: {formatDate(report.updatedAt)}</span>
              </div>
            </WorkspaceLink>
          </div>
        </div>
        <div className="flex shrink-0 items-start gap-2 pt-0.5">
          <Button asChild size="sm" className="shrink-0 gap-1.5 shadow-sm">
            <WorkspaceLink href={href}>
              {openLabel}
              <ArrowRight className="size-4" />
            </WorkspaceLink>
          </Button>
          {trailingAction}
        </div>
      </div>
    </Card>
  );
}
