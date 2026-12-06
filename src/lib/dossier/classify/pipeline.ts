import {
  compareRevisions,
  extractDocControl,
  type DocControl,
} from "@/lib/dossier/classify/doc-control";
import {
  looksLikeIndex,
  parseIndexRegister,
  type IndexRegisterEntry,
} from "@/lib/dossier/classify/index-register";
import {
  AUTO_ACCEPT_THRESHOLD,
  suggestSlots,
  type LearnedPattern,
  type SlotSuggestion,
} from "@/lib/dossier/classify/slot-rules";
import type { VersionText } from "@/lib/dossier/docx-text";
import { extractScopeCandidates } from "@/lib/dossier/scope-extract";

/**
 * Pure onboarding pipeline over a dossier's files: doc control → index
 * register → slot suggestions → version grouping and current revision →
 * queue conflicts. The server wraps it with storage and user decisions;
 * `pnpm dossier-eval --live-onboarding` runs it on the fixtures directly.
 */

export type PipelineFile = {
  id: string;
  filename: string;
  relativePath: string;
  sha256: string;
  uploadedAt: string;
  text: VersionText;
};

export type PipelineScope = {
  basicUdiDis: readonly string[];
  tradeName: string;
  /** Device type: slots of the other type are never suggested (plan 2, P17). Absent = IVD. */
  product?: "ivd" | "md";
};

export type QueueConflictKind =
  | "revision_conflict"
  | "doc_control_conflict"
  | "near_duplicate"
  | "current_unclear"
  | "out_of_scope";

export type QueueConflict = {
  key: string;
  kind: QueueConflictKind;
  docNumber: string | null;
  versionIds: string[];
  detail: string;
};

export type PipelineFileResult = {
  id: string;
  docControl: DocControl;
  suggestions: SlotSuggestion[];
  isIndex: boolean;
};

export type PipelineDocument = {
  docNumber: string;
  title: string;
  /** Oldest → newest revision. */
  versionIds: string[];
  currentVersionId: string;
};

export type PipelineResult = {
  files: PipelineFileResult[];
  documents: PipelineDocument[];
  register: { versionId: string; entries: IndexRegisterEntry[] } | null;
  conflicts: QueueConflict[];
};

function newerFirst(a: PipelineFile & { control: DocControl }, b: PipelineFile & { control: DocControl }): number {
  if (a.control.revision && b.control.revision) {
    const order = compareRevisions(a.control.revision, b.control.revision);
    if (order) return -order;
  }
  if (a.control.issueDate && b.control.issueDate && a.control.issueDate !== b.control.issueDate) {
    return a.control.issueDate < b.control.issueDate ? 1 : -1;
  }
  return a.uploadedAt < b.uploadedAt ? 1 : a.uploadedAt > b.uploadedAt ? -1 : 0;
}

function revisionsComparable(a: DocControl, b: DocControl): boolean {
  if (a.revision && b.revision && compareRevisions(a.revision, b.revision) != null) return true;
  return Boolean(a.issueDate && b.issueDate && a.issueDate !== b.issueDate);
}

export function runOnboardingPipeline(input: {
  files: readonly PipelineFile[];
  scope: PipelineScope;
  learnedPatterns: readonly LearnedPattern[];
}): PipelineResult {
  const withControl = input.files.map((file) => ({
    ...file,
    control: extractDocControl(file.filename, file.text),
  }));

  // 1. Group versions by doc number and pick the current one.
  const groups = new Map<string, (typeof withControl)[number][]>();
  for (const file of withControl) {
    if (!file.control.docNumber) continue;
    groups.set(file.control.docNumber, [...(groups.get(file.control.docNumber) ?? []), file]);
  }
  const conflicts: QueueConflict[] = [];
  const documents: PipelineDocument[] = [];
  for (const [docNumber, versions] of groups) {
    const sorted = [...versions].sort(newerFirst);
    const current = sorted[0]!;
    documents.push({
      docNumber,
      title: current.control.title ?? current.filename,
      versionIds: [...sorted].reverse().map((v) => v.id),
      currentVersionId: current.id,
    });
    for (let i = 0; i < sorted.length; i += 1) {
      for (let j = i + 1; j < sorted.length; j += 1) {
        const [a, b] = [sorted[i]!, sorted[j]!];
        if (a.control.revision && a.control.revision === b.control.revision && a.sha256 !== b.sha256) {
          conflicts.push({
            key: `near_duplicate:${docNumber}:${a.control.revision}`,
            kind: "near_duplicate",
            docNumber,
            versionIds: [a.id, b.id],
            detail: `Two different files claim ${docNumber} rev ${a.control.revision} (${a.filename}, ${b.filename}). Likely a re-export or an uncontrolled copy.`,
          });
        }
      }
    }
    if (sorted.length > 1 && !revisionsComparable(sorted[0]!.control, sorted[1]!.control)) {
      conflicts.push({
        key: `current_unclear:${docNumber}`,
        kind: "current_unclear",
        docNumber,
        versionIds: sorted.map((v) => v.id),
        detail: `Cannot tell which ${docNumber} file is current from revision or date; picked the latest upload (${current.filename}).`,
      });
    }
  }

  // 2. The register comes from the current version of the index document.
  let register: PipelineResult["register"] = null;
  const indexFlags = new Map<string, boolean>();
  for (const file of withControl) {
    const entries = parseIndexRegister(file.text.body);
    indexFlags.set(file.id, looksLikeIndex(file.control.title, entries));
  }
  const indexCandidates = withControl.filter((file) => indexFlags.get(file.id)).sort(newerFirst);
  const currentIds = new Set(documents.map((doc) => doc.currentVersionId));
  const indexFile =
    indexCandidates.find((file) => currentIds.has(file.id)) ?? indexCandidates[0] ?? null;
  if (indexFile) register = { versionId: indexFile.id, entries: parseIndexRegister(indexFile.text.body) };
  const registerByDoc = new Map(register?.entries.map((entry) => [entry.docNumber, entry]) ?? []);
  const indexLabel = indexFile
    ? `index ${indexFile.control.docNumber ?? indexFile.filename}${indexFile.control.revision ? ` rev ${indexFile.control.revision}` : ""}`
    : "";

  // 3. Revision vs index, and filename vs header disagreements.
  for (const doc of documents) {
    const entry = registerByDoc.get(doc.docNumber);
    const current = withControl.find((file) => file.id === doc.currentVersionId)!;
    if (entry?.revision && current.control.revision && entry.revision !== current.control.revision && current.id !== indexFile?.id) {
      conflicts.push({
        key: `revision_conflict:${doc.docNumber}`,
        kind: "revision_conflict",
        docNumber: doc.docNumber,
        versionIds: [current.id],
        detail: `File revision ${current.control.revision}; ${indexLabel} lists rev ${entry.revision}${entry.issueDate ? ` (${entry.issueDate})` : ""}.`,
      });
    }
  }
  for (const file of withControl) {
    for (const conflict of file.control.conflicts) {
      conflicts.push({
        key: `doc_control_conflict:${file.id}:${conflict.field}`,
        kind: "doc_control_conflict",
        docNumber: file.control.docNumber,
        versionIds: [file.id],
        detail: `${file.filename}: ${conflict.field} differs between ${Object.entries(conflict.values)
          .map(([source, value]) => `${source.replace("_", " ")} (${value})`)
          .join(" and ")}.`,
      });
    }
  }

  // 4. Documents for another device (Basic UDI-DI and trade name both foreign).
  if (input.scope.basicUdiDis.length > 0) {
    for (const file of withControl) {
      const found = extractScopeCandidates(file.text.body).basicUdiDi?.value;
      if (!found || input.scope.basicUdiDis.includes(found)) continue;
      if (input.scope.tradeName && file.text.body.includes(input.scope.tradeName)) continue;
      conflicts.push({
        key: `out_of_scope:${file.id}`,
        kind: "out_of_scope",
        docNumber: file.control.docNumber,
        versionIds: [file.id],
        detail: outOfScopeDetail(file.filename, found),
      });
    }
  }

  // 5. Slot suggestions (register title / Annex reference as a signal).
  const files: PipelineFileResult[] = withControl.map((file) => ({
    id: file.id,
    docControl: file.control,
    isIndex: indexFlags.get(file.id) ?? false,
    suggestions: suggestSlots({
      filename: file.filename,
      relativePath: file.relativePath,
      title: file.control.title,
      docNumber: file.control.docNumber,
      body: file.text.body,
      register: file.control.docNumber ? (registerByDoc.get(file.control.docNumber) ?? null) : null,
      learnedPatterns: input.learnedPatterns,
      product: input.scope.product,
    }),
  }));

  return { files, documents, register, conflicts };
}

const outOfScopeDetail = (filename: string, basicUdiDi: string) =>
  `${filename} names Basic UDI-DI ${basicUdiDi}, which is not in scope. Out of scope?`;

/**
 * Out-of-scope warnings are raised against the scope at sorting time. The
 * queue re-checks them against the scope as it is now: a warning whose
 * Basic UDI-DI has since been put in scope (or with no scope UDI to compare)
 * no longer applies.
 */
export function outOfScopeStillApplies(detail: string, scopeBasicUdiDis: readonly string[]): boolean {
  const named = /names Basic UDI-DI (\S+), which is not in scope/.exec(detail)?.[1];
  if (!named) return true;
  return scopeBasicUdiDis.length > 0 && !scopeBasicUdiDis.includes(named);
}

/** A file skips the queue when its slots are confident and nothing about it is disputed. */
export function isAutoAccepted(file: PipelineFileResult, conflicts: readonly QueueConflict[]): boolean {
  if (file.suggestions.length === 0) return false;
  if (file.suggestions.some((s) => s.confidence < AUTO_ACCEPT_THRESHOLD)) return false;
  return !conflicts.some((conflict) => conflict.versionIds.includes(file.id));
}
