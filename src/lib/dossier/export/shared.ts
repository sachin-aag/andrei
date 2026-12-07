import { activeFrameworks, activeMarkets, catalogueNames, MARKET_LABEL } from "@/lib/dossier/frameworks";
import type { DossierFindingDto, DossierFindingState } from "@/lib/dossier/dto";
import type { DossierScope } from "@/lib/dossier/scope";
import { DOSSIER_PURPOSE_LABELS, US_PATHWAY_LABEL } from "@/lib/dossier/scope";
import type { DossierReportData } from "@/lib/dossier/server/report";

export const SEVERITY_LABEL: Record<DossierFindingDto["severity"], string> = { high: "High", medium: "Medium", low: "Low" };

export const STATE_LABEL: Record<DossierFindingState, string> = {
  open: "Not reviewed",
  confirmed: "Confirmed",
  rejected: "Rejected",
  accepted_risk: "Risk accepted",
};

/** Footer note naming the catalogues this dossier was checked against (an MDR dossier is not "IVDR"). */
export function reportDisclaimer(scope: DossierScope): string {
  const frameworks = activeFrameworks(scope);
  const many = frameworks.length > 1;
  return `Produced by Andrei from the documents in the snapshot. Every finding quotes the passages it rests on. The requirement catalogue${many ? "s" : ""} (${catalogueNames(frameworks)}) ${many ? "are drafts" : "is a draft"} not yet reviewed by a regulatory affairs expert; findings support, and do not replace, the manufacturer's own review.`;
}

export function reportFileStem(report: Pick<DossierReportData, "dossier" | "snapshot">): string {
  const name = report.dossier.name.replace(/[^\w.-]+/g, "_").replace(/_+/g, "_").slice(0, 60);
  return `${name}_S${report.snapshot.seq}_gap_report`;
}

const join = (values: string[]) => (values.length ? values.join(", ") : "—");

/** Scope as label / value rows for the report header. */
export function scopeRows(scope: DossierScope): [string, string][] {
  return [
    ["Manufacturer", [scope.manufacturerName, scope.srn].filter(Boolean).join(", ") || "—"],
    ["Trade name", scope.tradeName || "—"],
    ["Basic UDI-DI", join(scope.basicUdiDis)],
    ["Variants", join(scope.variants.map((v) => [v.catalogueNumber, v.udiDi].filter(Boolean).join(" → ")))],
    ["Class / rule", [scope.deviceClass ? `Class ${scope.deviceClass}` : "", scope.classificationRule].filter(Boolean).join(", ") || "—"],
    ["Notified body", [scope.nbName, scope.nbNumber].filter(Boolean).join(" ") || "—"],
    ["Certificates", join(scope.certificateNumbers)],
    ["Markets", activeMarkets(scope).map((m) => MARKET_LABEL[m]).join(" + ") || "—"],
    ...(scope.marketsUs
      ? ([
          ["FDA class / pathway", [scope.us.deviceClass ? `Class ${scope.us.deviceClass}` : "", scope.us.pathway ? US_PATHWAY_LABEL[scope.us.pathway] : ""].filter(Boolean).join(", ") || "—"],
          ["Product code / regulation", [scope.us.productCode, scope.us.regulationNumber ? `21 CFR ${scope.us.regulationNumber}` : ""].filter(Boolean).join(", ") || "—"],
          ["Predicates", join(scope.us.predicates.map((p) => [p.submissionNumber, p.name].filter(Boolean).join(" ")))],
        ] as [string, string][])
      : []),
    ["Purpose of the review", scope.dossierPurpose ? DOSSIER_PURPOSE_LABELS[scope.dossierPurpose] : "—"],
  ];
}
