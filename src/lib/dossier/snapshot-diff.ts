import type { DossierScope } from "@/lib/dossier/scope";

/**
 * Snapshot diff (P7). Pure: two frozen snapshots in, the change between
 * them out. Findings are matched by fingerprint (check + field + subject +
 * deviating documents, never values):
 *
 * - verified: raised in the earlier snapshot, gone in the later one
 * - still open: raised in both
 * - new: raised only in the later one, never before
 * - reopened: raised in the later one, absent from the earlier one, but
 *   raised in a snapshot before that (it had been verified and came back)
 *
 * A finding someone rejected as wrong that is no longer raised is not a
 * fix; it is listed as "no longer raised".
 */

export type DiffFinding = {
  id: string;
  fingerprint: string;
  checkId: string;
  severity: string;
  title: string;
  docNumbers: string[];
  state: string;
};

export type DiffVersion = {
  versionId: string;
  docNumber: string | null;
  title: string | null;
  filename: string;
  revision: string | null;
  slots: string[];
};

export type DiffSide = { findings: DiffFinding[]; versions: DiffVersion[]; scope: DossierScope };

export type DocumentChange = {
  key: string;
  docNumber: string | null;
  title: string | null;
  change: "added" | "removed" | "revised";
  from: { filename: string; revision: string | null } | null;
  to: { filename: string; revision: string | null } | null;
};

export type ClosingVersion = { docNumber: string; fromRevision: string | null; toRevision: string | null; filename: string };

export type SnapshotDiff = {
  verified: { finding: DiffFinding; closedBy: ClosingVersion[] }[];
  stillOpen: { finding: DiffFinding; previousState: string }[];
  added: DiffFinding[];
  reopened: DiffFinding[];
  noLongerRaised: DiffFinding[];
  documents: DocumentChange[];
  scopeChanges: { field: string; label: string; from: string; to: string }[];
  /** Legacy devices only: revised documents that may make the change "significant" (IVDR Art. 110(3)). */
  significantChange: { docNumber: string | null; title: string | null; reason: string }[];
};

const SCOPE_LABELS: Partial<Record<keyof DossierScope, string>> = {
  manufacturerName: "Manufacturer",
  srn: "SRN",
  tradeName: "Trade name",
  basicUdiDis: "Basic UDI-DI",
  variants: "Variants",
  deviceClass: "Class",
  classificationRule: "Classification rule",
  ivrCodes: "IVR codes",
  emdnCode: "EMDN code",
  ivpCode: "IVP code",
  flags: "Device features",
  conformityRoute: "Conformity route",
  nbName: "Notified body",
  nbNumber: "Notified body number",
  certificateNumbers: "Certificate numbers",
  certificateExpiry: "Certificate expiry",
  legacyStatus: "Legacy status",
  legacyCertificateOrDocDate: "Legacy certificate / DoC date",
  marketsEu: "EU market",
  marketsUs: "US market",
};

const US_SCOPE_LABELS: Partial<Record<keyof DossierScope["us"], string>> = {
  deviceClass: "FDA class",
  pathway: "FDA pathway",
  productCode: "Product code",
  regulationNumber: "Regulation number",
  submissionNumber: "Submission number",
  predicates: "Predicate devices",
  indicationsForUse: "Indications for use",
  useType: "Rx / OTC",
};

/** Reader-facing name of a scope field from a validation path (["scope", "us", "productCode"] → "Product code"). */
export function scopeFieldLabel(path: readonly PropertyKey[]): string | null {
  const keys = path.filter((key): key is string => typeof key === "string" && key !== "scope");
  if (keys[0] === "us" && keys[1]) return US_SCOPE_LABELS[keys[1] as keyof DossierScope["us"]] ?? null;
  return (keys[0] && SCOPE_LABELS[keys[0] as keyof DossierScope]) || null;
}

/** Slots whose revision can change the design or intended purpose of a legacy device. */
const SIGNIFICANT_SLOTS: Record<string, string> = {
  intended_purpose: "intended purpose",
  ifu: "instructions for use (intended purpose, specimens, users)",
  labels: "labelling",
  device_description: "device description and specification",
  design: "design information",
};

export const documentKey = (version: DiffVersion) => version.docNumber ?? `file:${version.filename}`;

const show = (value: unknown): string => {
  if (value == null || value === "") return "—";
  if (Array.isArray(value)) {
    if (value.length === 0) return "—";
    return value
      .map((item) => (typeof item === "object" && item ? Object.values(item).filter(Boolean).join(" ") : String(item)))
      .join(", ");
  }
  return String(value);
};

export function diffSnapshots(previous: DiffSide, current: DiffSide, earlierFingerprints: ReadonlySet<string>): SnapshotDiff {
  const before = new Map(previous.findings.map((f) => [f.fingerprint, f]));
  const after = new Map(current.findings.map((f) => [f.fingerprint, f]));

  const documents = diffDocuments(previous.versions, current.versions);
  const revisedByDoc = new Map(documents.filter((d) => d.docNumber && d.change !== "removed").map((d) => [d.docNumber!, d]));

  const verified: SnapshotDiff["verified"] = [];
  const noLongerRaised: DiffFinding[] = [];
  for (const finding of previous.findings) {
    if (after.has(finding.fingerprint)) continue;
    if (finding.state === "rejected") {
      noLongerRaised.push(finding);
      continue;
    }
    const closedBy = finding.docNumbers.flatMap((docNumber) => {
      const change = revisedByDoc.get(docNumber);
      return change?.to
        ? [{ docNumber, fromRevision: change.from?.revision ?? null, toRevision: change.to.revision, filename: change.to.filename }]
        : [];
    });
    verified.push({ finding, closedBy });
  }

  const stillOpen: SnapshotDiff["stillOpen"] = [];
  const added: DiffFinding[] = [];
  const reopened: DiffFinding[] = [];
  for (const finding of current.findings) {
    const earlier = before.get(finding.fingerprint);
    if (earlier) stillOpen.push({ finding, previousState: earlier.state });
    else if (earlierFingerprints.has(finding.fingerprint)) reopened.push(finding);
    else added.push(finding);
  }

  const scopeChanges = (Object.keys(SCOPE_LABELS) as (keyof DossierScope)[]).flatMap((field) => {
    const from = show(previous.scope[field]);
    const to = show(current.scope[field]);
    return from === to ? [] : [{ field: field as string, label: SCOPE_LABELS[field]!, from, to }];
  });
  if (current.scope.marketsUs || previous.scope.marketsUs) {
    for (const field of Object.keys(US_SCOPE_LABELS) as (keyof DossierScope["us"])[]) {
      const from = show(previous.scope.us?.[field]);
      const to = show(current.scope.us?.[field]);
      if (from !== to) scopeChanges.push({ field: `us.${field}`, label: US_SCOPE_LABELS[field]!, from, to });
    }
  }

  const significantChange =
    current.scope.legacyStatus && current.scope.legacyStatus !== "none"
      ? documents.flatMap((change) => {
          if (change.change !== "revised") return [];
          const version = current.versions.find((v) => documentKey(v) === change.key);
          const slot = version?.slots.find((s) => SIGNIFICANT_SLOTS[s]);
          return slot
            ? [
                {
                  docNumber: change.docNumber,
                  title: change.title,
                  reason: `Revised ${SIGNIFICANT_SLOTS[slot]}. For a legacy device, a change to the design or intended purpose ends the transition period (Art. 110(3)); confirm it is not significant.`,
                },
              ]
            : [];
        })
      : [];

  return { verified, stillOpen, added, reopened, noLongerRaised, documents, scopeChanges, significantChange };
}

export function diffDocuments(previous: DiffVersion[], current: DiffVersion[]): DocumentChange[] {
  const before = new Map(previous.map((v) => [documentKey(v), v]));
  const after = new Map(current.map((v) => [documentKey(v), v]));
  const changes: DocumentChange[] = [];
  for (const [key, version] of after) {
    const old = before.get(key);
    if (!old) {
      changes.push({ key, docNumber: version.docNumber, title: version.title, change: "added", from: null, to: pick(version) });
    } else if (old.versionId !== version.versionId) {
      changes.push({ key, docNumber: version.docNumber, title: version.title ?? old.title, change: "revised", from: pick(old), to: pick(version) });
    }
  }
  for (const [key, version] of before) {
    if (!after.has(key)) {
      changes.push({ key, docNumber: version.docNumber, title: version.title, change: "removed", from: pick(version), to: null });
    }
  }
  const order = { revised: 0, added: 1, removed: 2 } as const;
  return changes.sort((a, b) => order[a.change] - order[b.change] || a.key.localeCompare(b.key, undefined, { numeric: true }));
}

const pick = (v: DiffVersion) => ({ filename: v.filename, revision: v.revision });

/** "07_IFU rev A → rev B", "12_PMS added", "Old.pdf removed": one line per changed document. */
export function describeDocumentChange(doc: DocumentChange): string {
  const name = doc.docNumber ?? doc.to?.filename ?? doc.from?.filename ?? doc.key;
  if (doc.change === "added") return `${name} added`;
  if (doc.change === "removed") return `${name} removed`;
  const from = doc.from?.revision;
  const to = doc.to?.revision;
  if (from && to && from !== to) return `${name} rev ${from} → rev ${to}`;
  return `${name} replaced by ${doc.to?.filename ?? "a new file"}`;
}
