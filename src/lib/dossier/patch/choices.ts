import type { Citation } from "@/lib/dossier/engine/types";
import { referenceCitations, type PatchFinding } from "@/lib/dossier/patch/draft";

/**
 * What a reviewer can decide about a confirmed finding before a fix is
 * drafted. The engine assumes one side is wrong (the document that differs
 * from the others, the claim without evidence, the citation of an old
 * revision); the reviewer may pick the other side. Pure: the server turns a
 * choice into one drafted fix per document it changes.
 */

export type FixChoiceTarget = { versionId: string; label: string };

export type FixChoice = {
  /** Stable across snapshots while the finding's values stay the same. */
  key: string;
  /** "2–30 °C is correct" / "Remove the claim from ND-IFU-301". */
  label: string;
  /** Who says it, and what happens when it is chosen. */
  detail: string;
  /** edit: draft a fix in each target. record: no document changes; the decision is kept on the finding. */
  action: "edit" | "record";
  /** The engine's own assumption (preselected). */
  engineDefault: boolean;
  /** The value taken as correct, when the finding compares values. */
  value: string | null;
  /** Documents that say the chosen value (shown, not changed). */
  sources: string[];
  /** Documents changed to match (action "edit"). */
  targets: FixChoiceTarget[];
  /** Passages each target must agree with. */
  references: Citation[];
};

const label = (c: Pick<Citation, "docNumber" | "filename">) => c.docNumber ?? c.filename;
const norm = (value: string) =>
  value
    .toLowerCase()
    .replace(/[‒-―−]/g, "-")
    .replace(/\s+/g, " ")
    .trim();

function uniqueTargets(citations: Citation[]): FixChoiceTarget[] {
  const byLabel = new Map<string, FixChoiceTarget>();
  for (const c of citations) if (!byLabel.has(label(c))) byLabel.set(label(c), { versionId: c.versionId, label: label(c) });
  return [...byLabel.values()];
}

const docList = (labels: string[]) =>
  labels.length <= 1 ? (labels[0] ?? "") : `${labels.slice(0, -1).join(", ")} and ${labels[labels.length - 1]}`;

/** The engine's own direction: change the deviating document to agree with every other cited passage. */
function engineChoice(finding: PatchFinding, overrides: Partial<FixChoice> = {}): FixChoice {
  const deviation = finding.citations.find((c) => c.role === "deviation") ?? null;
  const references = referenceCitations(finding.citations, deviation);
  const sources = [...new Set(references.filter((c) => c.role === "reference").map(label))];
  const target = deviation ? [{ versionId: deviation.versionId, label: label(deviation) }] : [];
  return {
    key: "engine",
    label: finding.referenceValue ? `${finding.referenceValue} is correct` : "Fix the document the finding points at",
    detail: target.length ? `Andrei changes ${target[0]!.label} to agree with ${sources.length ? docList(sources) : "the reference"}.` : "",
    action: "edit",
    engineDefault: true,
    value: finding.referenceValue,
    sources,
    targets: target,
    references,
    ...overrides,
  };
}

/** Checks that compare documents with the scope: taking a document's value means the scope is wrong too. */
const SCOPE_CHECKS = new Set(["C-01", "C-03", "C-04"]);

type Side = { key: string; value: string | null; citations: Citation[]; engine: boolean };

/**
 * The values an inconsistency compares, one side per distinct value. A side
 * with no document (the scope) can be chosen, but changing the scope is done
 * on the Scope tab, not drafted here.
 */
function sides(finding: PatchFinding): Side[] {
  const compared = finding.citations.filter((c) => c.role !== "context");
  const deviation = compared.filter((c) => c.role === "deviation");
  const reference = compared.filter((c) => c.role === "reference");
  const byValue = compared.every((c) => c.value);
  const groups = new Map<string, Side>();
  if (byValue) {
    for (const c of compared) {
      const key = `value:${norm(c.value!)}`;
      const side = groups.get(key) ?? { key, value: c.value!, citations: [], engine: false };
      side.citations.push(c);
      groups.set(key, side);
    }
  } else {
    if (deviation.length) groups.set("role:deviation", { key: "role:deviation", value: deviation.find((c) => c.value)?.value ?? null, citations: deviation, engine: false });
    if (reference.length) groups.set("role:reference", { key: "role:reference", value: finding.referenceValue, citations: reference, engine: false });
  }
  // The engine's side holds the reference passages (or, with none, is the scope's value).
  const engineSide = [...groups.values()].find((s) => s.citations.some((c) => c.role === "reference") && !s.citations.some((c) => c.role === "deviation"));
  if (engineSide) engineSide.engine = true;
  else if (finding.referenceValue && ![...groups.values()].some((s) => s.value && norm(s.value) === norm(finding.referenceValue!))) {
    groups.set("scope", { key: "scope", value: finding.referenceValue, citations: [], engine: true });
  }
  return [...groups.values()].sort((a, b) => Number(b.engine) - Number(a.engine));
}

function inconsistencyChoices(finding: PatchFinding): FixChoice[] {
  const all = sides(finding);
  if (all.length < 2 || !all.some((s) => s.engine)) return [engineChoice(finding)];
  return all.map((side) => {
    const sources = [...new Set(side.citations.map(label))];
    const valueText = side.value ?? `What ${docList(sources)} say${sources.length === 1 ? "s" : ""}`;
    if (side.engine) {
      return engineChoice(finding, {
        key: side.key,
        label: `${valueText} is correct`,
        value: side.value ?? finding.referenceValue,
        sources: side.key === "scope" ? ["the scope"] : sources,
        detail: engineChoice(finding).detail || "Andrei changes the document the finding points at.",
      });
    }
    const others = all.filter((s) => s !== side).flatMap((s) => s.citations);
    const targets = uniqueTargets(others).filter((t) => !sources.includes(t.label));
    const scopeDisagrees = all.some((s) => s !== side && s.key === "scope") || SCOPE_CHECKS.has(finding.checkId);
    return {
      key: side.key,
      label: `${valueText} is correct`,
      detail: [
        targets.length ? `Andrei changes ${docList(targets.map((t) => t.label))} to agree with ${docList(sources)}.` : "",
        scopeDisagrees ? "Correct the value on the Scope tab as well, then run the checks again." : "",
      ]
        .filter(Boolean)
        .join(" "),
      action: targets.length ? "edit" : "record",
      engineDefault: false,
      value: side.value,
      sources,
      targets,
      references: side.citations,
    } satisfies FixChoice;
  });
}

function claimChoices(finding: PatchFinding): FixChoice[] {
  const remove = engineChoice(finding);
  const target = remove.targets[0]?.label ?? "the document";
  return [
    {
      ...remove,
      key: "remove_claim",
      label: `Remove the claim from ${target}`,
      detail: `Andrei drafts an edit that takes the claim out of ${target} (or states it is not validated).`,
      value: null,
    },
    {
      key: "keep_claim",
      label: "Keep the claim: it needs evidence",
      detail: "No document is changed. Add the study that supports the claim to the dossier; the finding stays open for an expert until the checks are run again.",
      action: "record",
      engineDefault: false,
      value: null,
      sources: [],
      targets: [],
      references: [],
    },
  ];
}

function revisionChoices(finding: PatchFinding): FixChoice[] {
  const deviation = finding.citations.find((c) => c.role === "deviation");
  const index = finding.citations.find((c) => c.role === "reference");
  if (!deviation) return [engineChoice(finding)];
  if (finding.fieldType === "file_revision") {
    // The file's own revision vs the index: Andrei never rewrites a document's own revision number.
    const choices: FixChoice[] = [
      {
        key: "index_right",
        label: `The index is right (${index?.value ?? finding.referenceValue ?? "its revision"})`,
        detail: `No document is changed. Upload ${label(deviation)} ${index?.value ?? finding.referenceValue ?? "at the indexed revision"} in its place.`,
        action: "record",
        engineDefault: true,
        value: index?.value ?? finding.referenceValue,
        sources: index ? [label(index)] : [],
        targets: [],
        references: [],
      },
    ];
    if (index) {
      choices.push({
        key: "file_right",
        label: `The uploaded file is right (${deviation.value ?? "its revision"})`,
        detail: `Andrei changes the index ${label(index)} to list ${label(deviation)} ${deviation.value ?? "at the uploaded revision"}.`,
        action: "edit",
        engineDefault: false,
        value: deviation.value ?? null,
        sources: [label(deviation)],
        targets: [{ versionId: index.versionId, label: label(index) }],
        references: [deviation],
      });
    }
    return choices;
  }
  const update = engineChoice(finding);
  return [
    {
      ...update,
      key: "update_citation",
      label: `Update the citation to ${finding.referenceValue ?? "the current revision"}`,
      detail: `Andrei changes the citation in ${label(deviation)}.`,
    },
    {
      key: "keep_citation",
      label: "The older revision is cited on purpose",
      detail: `No document is changed. ${label(deviation)} keeps citing ${deviation.value ?? "the older revision"}; say why in a note when you accept the risk.`,
      action: "record",
      engineDefault: false,
      value: deviation.value ?? null,
      sources: [label(deviation)],
      targets: [],
      references: [],
    },
  ];
}

export function fixChoices(finding: PatchFinding): FixChoice[] {
  if (finding.kind === "inconsistent") return inconsistencyChoices(finding);
  if (finding.kind === "unsupported_claim") return claimChoices(finding);
  if (finding.kind === "outdated_reference") return revisionChoices(finding);
  return [engineChoice(finding)];
}

export function defaultChoice(choices: FixChoice[]): FixChoice {
  return choices.find((c) => c.engineDefault) ?? choices[0]!;
}

/**
 * The finding as the drafter sees it for one target of a choice: the
 * target's passages are the ones to change, the chosen side's the ones to
 * agree with. The engine's own direction is left exactly as the check wrote it.
 */
export function findingForTarget(finding: PatchFinding, choice: FixChoice, target: FixChoiceTarget): PatchFinding {
  if (choice.engineDefault) return finding;
  const isTarget = (c: Citation) => label(c) === target.label;
  return {
    ...finding,
    referenceValue: choice.value,
    citations: [
      ...finding.citations.filter(isTarget).map((c) => ({ ...c, role: "deviation" as const })),
      ...choice.references.filter((c) => !isTarget(c)).map((c) => ({ ...c, role: "reference" as const })),
    ],
    reviewerChoice: `${choice.label}. The reviewer chose this over the finding's own assumption: change ${target.label} to agree with ${docList(choice.sources)}.`,
  };
}
