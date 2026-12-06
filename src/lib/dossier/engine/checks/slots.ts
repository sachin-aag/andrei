import { catalogueRowsForSlot, formatCatalogueRef } from "@/lib/dossier/catalogue";
import { activeFrameworks } from "@/lib/dossier/frameworks";
import { docsInSlots, finding } from "@/lib/dossier/engine/checks/helpers";
import { citeLine, docLabel, documentLines } from "@/lib/dossier/engine/text";
import type { CheckContext, CheckRunResult } from "@/lib/dossier/engine/types";

/**
 * SLOT: required documents present (Module 2 slot states). A required slot
 * with no document is a finding that says what was searched; "not
 * applicable" needs a reason (enforced at the queue). Also flags the IFU
 * standing in for the device description, a common NB finding.
 */
export function checkSlots(ctx: CheckContext): CheckRunResult {
  const findings = [];
  const fileCount = ctx.documents.length;
  for (const slot of ctx.slots) {
    if (slot.state !== "missing" && slot.state !== "missing_confirmed") continue;
    const rows = catalogueRowsForSlot(slot.key, activeFrameworks(ctx.scope), ctx.scope.product).map((row) => formatCatalogueRef(row.framework, row.id));
    findings.push(
      finding({
        checkId: "SLOT",
        severity: "high",
        kind: "missing",
        fieldType: "slot",
        subjectKey: slot.key,
        title: `${slot.label}: no document`,
        message:
          slot.state === "missing_confirmed"
            ? `A reviewer confirmed that no document exists for ${slot.label}.${slot.reason ? ` Note: ${slot.reason}` : ""}`
            : `No document fills ${slot.label}. Searched the titles, document numbers, the index register, file names and folder names of ${fileCount} readable file${fileCount === 1 ? "" : "s"}. Upload it, assign a file in the confirmation queue, or mark the slot not applicable with a reason.`,
        referenceValue: null,
        citations: [],
        catalogueRefs: rows.slice(0, 6),
      })
    );
  }

  // IFU used as the device description (Annex II 1.1 asks for its own description).
  const description = docsInSlots(ctx, ["device_description"]);
  if (description.length > 0 && description.every((doc) => doc.slots.includes("ifu"))) {
    const doc = description[0]!;
    findings.push(
      finding({
        checkId: "SLOT",
        severity: "medium",
        kind: "incomplete",
        fieldType: "slot",
        subjectKey: "device_description:ifu",
        title: "The IFU stands in for the device description",
        message: `${docLabel(doc)} is the only document in the device description slot. Annex II Section 1 expects a device description and specification document, not the instructions for use.`,
        referenceValue: null,
        citations: [citeLine(doc, Math.max(0, documentLines(doc).lines.findIndex(Boolean)), "deviation")],
        catalogueRefs: ["T-1.1(a)"],
      })
    );
  }
  return { checkId: "SLOT", findings, skipped: null };
}
