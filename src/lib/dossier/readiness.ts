import { getCheck } from "@/lib/dossier/catalogue/checks";
import { getSlot, type SlotGroup } from "@/lib/dossier/catalogue/slots";

/**
 * NB-readiness by technical-documentation area (P8). No single score
 * (Module 6): per Annex II / III area, the slots that are present, missing
 * or not applicable, and the findings still open by severity.
 */

export type ReadinessAreaKey = "admin" | "a2_1" | "a2_2" | "a2_3" | "a2_4" | "a2_5" | "a2_6" | "a3";

export const READINESS_AREAS: { key: ReadinessAreaKey; ref: string; label: string; groups: SlotGroup[] }[] = [
  { key: "a2_1", ref: "Annex II 1", label: "Device description and specification", groups: ["identity"] },
  { key: "a2_2", ref: "Annex II 2", label: "Information supplied by the manufacturer", groups: ["labelling"] },
  { key: "a2_3", ref: "Annex II 3", label: "Design and manufacturing", groups: ["design_manufacturing"] },
  { key: "a2_4", ref: "Annex II 4", label: "General safety and performance requirements", groups: ["gspr"] },
  { key: "a2_5", ref: "Annex II 5", label: "Benefit-risk analysis and risk management", groups: ["risk"] },
  { key: "a2_6", ref: "Annex II 6", label: "Verification, validation and performance evaluation", groups: ["verification", "performance_evaluation"] },
  { key: "a3", ref: "Annex III", label: "Post-market surveillance", groups: ["post_market"] },
  { key: "admin", ref: "Admin", label: "Index, NB application and certificates", groups: ["admin", "other"] },
];

const AREA_BY_GROUP = new Map(READINESS_AREAS.flatMap((area) => area.groups.map((group) => [group, area.key] as const)));

export type ReadinessSlot = { key: string; state: "present" | "queued" | "missing" | "missing_confirmed" | "not_applicable" };
export type ReadinessFinding = {
  checkId: string;
  subjectKey?: string | null;
  severity: string;
  state: string;
  /** Doc numbers of the deviating documents, first one decides the area. */
  docNumbers: string[];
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

const areaOfSlot = (slotKey: string): ReadinessAreaKey | null => {
  const slot = getSlot(slotKey);
  return slot ? (AREA_BY_GROUP.get(slot.group) ?? "admin") : null;
};

/** Area a finding belongs to: the missing slot, the deviating document's slot, else the check's first document slot. */
export function areaOfFinding(finding: ReadinessFinding, docSlots: ReadonlyMap<string, readonly string[]>): ReadinessAreaKey {
  if (finding.checkId === "SLOT" && finding.subjectKey) {
    const area = areaOfSlot(finding.subjectKey.split(":")[0]!);
    if (area) return area;
  }
  for (const docNumber of finding.docNumbers) {
    for (const slot of docSlots.get(docNumber) ?? []) {
      const area = areaOfSlot(slot);
      if (area) return area;
    }
  }
  const first = getCheck(finding.checkId)?.documentSlots[0];
  return (first && areaOfSlot(first)) || "admin";
}

const OPEN_STATES = new Set(["open", "confirmed"]);

export function computeReadiness(
  slots: readonly ReadinessSlot[],
  findings: readonly ReadinessFinding[],
  docSlots: ReadonlyMap<string, readonly string[]>
): ReadinessArea[] {
  return READINESS_AREAS.map((area) => {
    const inArea = slots.filter((slot) => areaOfSlot(slot.key) === area.key);
    const missing = inArea.filter((s) => s.state === "missing" || s.state === "missing_confirmed");
    const ofArea = findings.filter((f) => areaOfFinding(f, docSlots) === area.key);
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
