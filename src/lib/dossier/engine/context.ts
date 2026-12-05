import { DOC_NUMBER_PATTERN } from "@/lib/dossier/classify/doc-control";
import type { IndexRegisterEntry } from "@/lib/dossier/classify/index-register";
import { requiredSlots, slotLabelForScope } from "@/lib/dossier/catalogue/slots";
import { applicabilityScopeOf, type DossierScope } from "@/lib/dossier/scope";
import type { CheckContext, CheckDocument, LlmRunner, SlotStateForChecks } from "@/lib/dossier/engine/types";

/**
 * Builds the check context from the working state of a dossier (or from the
 * eval fixtures). Only current revisions are checked; superseded files only
 * count as "this document number exists".
 */
export function buildCheckContext(input: {
  scope: DossierScope;
  documents: CheckDocument[];
  /** Doc numbers of superseded or unread files (existence only). */
  otherDocNumbers?: string[];
  register: { versionId: string; entries: IndexRegisterEntry[] } | null;
  /** Slot states as the queue shows them; derived from document slots when omitted. */
  slots?: SlotStateForChecks[];
  llm: LlmRunner | null;
}): CheckContext {
  const registerDoc = input.register
    ? input.documents.find((doc) => doc.versionId === input.register!.versionId) ?? null
    : null;
  const known = new Set<string>();
  for (const doc of input.documents) if (doc.docNumber) known.add(doc.docNumber);
  for (const number of input.otherDocNumbers ?? []) known.add(number);
  for (const entry of input.register?.entries ?? []) known.add(entry.docNumber);
  // The index also lists supporting records ("ND-RM-500 Risk management file (full)").
  if (registerDoc) {
    for (const match of registerDoc.text.body.matchAll(new RegExp(DOC_NUMBER_PATTERN.source, "g"))) {
      const prefix = match[0].split("-")[0];
      if ([...known].some((k) => k.startsWith(`${prefix}-`))) known.add(match[0]);
    }
  }
  const applicability = applicabilityScopeOf(input.scope);
  const slots =
    input.slots ??
    requiredSlots(applicability).map((slot) => ({
      key: slot.key,
      label: slotLabelForScope(slot, applicability),
      state: input.documents.some((doc) => doc.slots.includes(slot.key)) ? ("present" as const) : ("missing" as const),
      reason: null,
    }));
  return {
    scope: input.scope,
    // One order everywhere (app, eval, tests): messages and citation lists do not depend on how files were loaded.
    documents: [...input.documents].sort(
      (a, b) =>
        (a.docNumber ?? "\uffff").localeCompare(b.docNumber ?? "\uffff", undefined, { numeric: true }) ||
        a.filename.localeCompare(b.filename) ||
        a.versionId.localeCompare(b.versionId)
    ),
    register: input.register ? { docNumber: registerDoc?.docNumber ?? null, entries: input.register.entries } : null,
    knownDocNumbers: [...known].sort(),
    slots,
    llm: input.llm,
  };
}
