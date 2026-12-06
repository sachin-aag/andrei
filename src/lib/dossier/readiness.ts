import { getCheck } from "@/lib/dossier/catalogue/checks";
import { DOSSIER_SLOTS, type SlotGroup } from "@/lib/dossier/catalogue/slots";
import type { Market } from "@/lib/dossier/frameworks";

/**
 * NB-readiness by technical-documentation area (P8). No single score
 * (Module 6): per Annex II / III area, the slots that are present, missing
 * or not applicable, and the findings still open by severity.
 */

export type ReadinessAreaKey = string;

type AreaDefinition = { key: string; ref: string; label: string; slots: readonly string[] };

export type ReadinessScheme = {
  key: "ivdr" | "estar";
  market: Market;
  title: string;
  areas: readonly AreaDefinition[];
};

const slotsOfGroups = (...groups: SlotGroup[]) => DOSSIER_SLOTS.filter((slot) => groups.includes(slot.group)).map((slot) => slot.key);

/** IVDR technical documentation (Annex II / III). */
export const READINESS_AREAS: readonly AreaDefinition[] = [
  { key: "a2_1", ref: "Annex II 1", label: "Device description and specification", slots: slotsOfGroups("identity") },
  { key: "a2_2", ref: "Annex II 2", label: "Information supplied by the manufacturer", slots: slotsOfGroups("labelling") },
  { key: "a2_3", ref: "Annex II 3", label: "Design and manufacturing", slots: slotsOfGroups("design_manufacturing") },
  { key: "a2_4", ref: "Annex II 4", label: "General safety and performance requirements", slots: slotsOfGroups("gspr") },
  { key: "a2_5", ref: "Annex II 5", label: "Benefit-risk analysis and risk management", slots: slotsOfGroups("risk") },
  { key: "a2_6", ref: "Annex II 6", label: "Verification, validation and performance evaluation", slots: slotsOfGroups("verification", "performance_evaluation") },
  { key: "a3", ref: "Annex III", label: "Post-market surveillance", slots: slotsOfGroups("post_market") },
  { key: "admin", ref: "Admin", label: "Index, NB application and certificates", slots: slotsOfGroups("admin", "other").filter((key) => key !== "fda_ai_letter") },
];

/** FDA eSTAR sections for an IVD 510(k) (plan 2, P14: US-08 completeness per section). */
export const ESTAR_AREAS: readonly AreaDefinition[] = [
  { key: "estar_applicant", ref: "eSTAR", label: "Applicant information and cover letter", slots: ["us_cover_letter", "dossier_index", "fda_ai_letter"] },
  { key: "estar_description", ref: "eSTAR", label: "Device description", slots: ["device_description", "udi_register", "accessories_generations"] },
  { key: "estar_ifu", ref: "eSTAR", label: "Indications for use (Form 3881)", slots: ["us_indications_form", "intended_purpose"] },
  { key: "estar_se", ref: "eSTAR", label: "Predicates and substantial equivalence", slots: ["us_se_comparison"] },
  { key: "estar_labeling", ref: "eSTAR", label: "Labeling", slots: ["labels", "ifu"] },
  { key: "estar_shelf_life", ref: "eSTAR", label: "Shelf life", slots: ["stability", "shelf_life"] },
  { key: "estar_software", ref: "eSTAR", label: "Software and cybersecurity", slots: ["us_software_cyber", "special_verification", "software_lifecycle"] },
  { key: "estar_performance", ref: "eSTAR", label: "Performance testing (bench, biocompatibility, sterility, analytical and clinical)", slots: ["analytical_performance", "clinical_performance", "risk_management", "preclinical_testing", "biological_evaluation", "sterilisation_validation", "usability", "measuring_accuracy", "cer"] },
  { key: "estar_admin", ref: "eSTAR", label: "Administrative documentation (510(k) summary, truthful and accurate)", slots: ["us_510k_summary", "us_truthful_accurate"] },
];

export const READINESS_SCHEMES: Record<Market, ReadinessScheme> = {
  eu: { key: "ivdr", market: "eu", title: "Notified body readiness", areas: READINESS_AREAS },
  us: { key: "estar", market: "us", title: "FDA eSTAR readiness", areas: ESTAR_AREAS },
};

export type ReadinessSlot = { key: string; state: "present" | "queued" | "missing" | "missing_confirmed" | "not_applicable" };
export type ReadinessFinding = {
  checkId: string;
  subjectKey?: string | null;
  severity: string;
  state: string;
  /** Doc numbers of the deviating documents, first one decides the area. */
  docNumbers: string[];
  /** Markets the finding applies to; absent = EU (before plan 2). */
  markets?: readonly Market[];
};

export type ReadinessArea = {
  key: ReadinessAreaKey;
  ref: string;
  label: string;
  slots: { present: number; missing: number; notApplicable: number; queued: number; missingKeys: string[] };
  open: { high: number; medium: number; low: number };
  reviewed: number;
  status: "gaps" | "to_review" | "ready" | "empty";
};

const areaOfSlotIn = (areas: readonly AreaDefinition[], slotKey: string): string | null =>
  areas.find((area) => area.slots.includes(slotKey))?.key ?? null;

/** Area a finding belongs to: the missing slot, the deviating document's slot, else the check's first document slot. */
export function areaOfFinding(
  finding: ReadinessFinding,
  docSlots: ReadonlyMap<string, readonly string[]>,
  areas: readonly AreaDefinition[] = READINESS_AREAS
): ReadinessAreaKey {
  const fallback = areas[areas.length - 1]!.key;
  if (finding.checkId === "SLOT" && finding.subjectKey) {
    const area = areaOfSlotIn(areas, finding.subjectKey.split(":")[0]!);
    if (area) return area;
  }
  for (const docNumber of finding.docNumbers) {
    for (const slot of docSlots.get(docNumber) ?? []) {
      const area = areaOfSlotIn(areas, slot);
      if (area) return area;
    }
  }
  for (const slot of getCheck(finding.checkId)?.documentSlots ?? []) {
    const area = areaOfSlotIn(areas, slot);
    if (area) return area;
  }
  return fallback;
}

const OPEN_STATES = new Set(["open", "confirmed"]);

export function computeReadiness(
  slots: readonly ReadinessSlot[],
  findings: readonly ReadinessFinding[],
  docSlots: ReadonlyMap<string, readonly string[]>,
  scheme: ReadinessScheme = READINESS_SCHEMES.eu
): ReadinessArea[] {
  const areas = scheme.areas;
  const ofMarket = findings.filter((f) => (f.markets?.length ? f.markets : ["eu"]).includes(scheme.market));
  return areas.map((area) => {
    const inArea = slots.filter((slot) => area.slots.includes(slot.key));
    const missing = inArea.filter((s) => s.state === "missing" || s.state === "missing_confirmed");
    const ofArea = ofMarket.filter((f) => areaOfFinding(f, docSlots, areas) === area.key);
    const open = { high: 0, medium: 0, low: 0 };
    for (const finding of ofArea) {
      if (!OPEN_STATES.has(finding.state)) continue;
      if (finding.severity === "high" || finding.severity === "medium" || finding.severity === "low") open[finding.severity] += 1;
    }
    const unreviewed = ofArea.filter((f) => f.state === "open").length;
    const status: ReadinessArea["status"] =
      inArea.length === 0 && ofArea.length === 0
        ? "empty"
        : missing.length > 0 || open.high > 0
          ? "gaps"
          : unreviewed > 0 || open.medium + open.low > 0
            ? "to_review"
            : "ready";
    return {
      key: area.key,
      ref: area.ref,
      label: area.label,
      slots: {
        present: inArea.filter((s) => s.state === "present").length,
        queued: inArea.filter((s) => s.state === "queued").length,
        missing: missing.length,
        notApplicable: inArea.filter((s) => s.state === "not_applicable").length,
        missingKeys: missing.map((s) => s.key),
      },
      open,
      reviewed: ofArea.length - unreviewed,
      status,
    };
  });
}

const STATUS_ORDER: Record<ReadinessArea["status"], number> = { gaps: 0, to_review: 1, ready: 2, empty: 3 };

/** Gaps first, then areas to review, keeping the scheme's order within each. */
export function sortGapsFirst(areas: readonly ReadinessArea[]): ReadinessArea[] {
  return areas.map((area, index) => ({ area, index })).sort((a, b) => STATUS_ORDER[a.area.status] - STATUS_ORDER[b.area.status] || a.index - b.index).map(({ area }) => area);
}
