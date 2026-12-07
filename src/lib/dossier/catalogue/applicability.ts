import {
  CATALOGUE_TAG_TO_FLAG,
  type ApplicabilityScope,
  type DeviceFlag,
  type IvdrClass,
} from "@/lib/dossier/catalogue/scope-flags";

export type RowApplicability = "applies" | "not_applicable" | "conditional";

export type RowApplicabilityResult = {
  status: RowApplicability;
  reason: string;
};

const TAG_PATTERN = new RegExp(
  `(?<![A-Z_-])(${Object.keys(CATALOGUE_TAG_TO_FLAG)
    .sort((a, b) => b.length - a.length)
    .map((tag) => tag.replace(/[/-]/g, (c) => `\\${c}`))
    .join("|")})(?![A-Z_])`,
  "g"
);

function tagsIn(text: string): DeviceFlag[] {
  const flags = new Set<DeviceFlag>();
  for (const match of text.toUpperCase().matchAll(TAG_PATTERN)) {
    const flag = CATALOGUE_TAG_TO_FLAG[match[1]];
    if (flag) flags.add(flag);
  }
  return [...flags];
}

function classesIn(text: string): IvdrClass[] {
  const match = /\bCLASS(?:ES)?\s+([A-D](?:\s*(?:,|AND|OR|\/)\s*[A-D])*)\b/i.exec(text);
  if (!match) return [];
  return [...new Set(match[1].toUpperCase().match(/[A-D]/g) ?? [])] as IvdrClass[];
}

const hasAny = (scope: ApplicabilityScope, flags: readonly DeviceFlag[]) =>
  flags.some((flag) => scope.flags.includes(flag));

/**
 * Evaluates a Catalogue v1 `Applicability conditions` cell against the
 * dossier scope. "conditional" means the rule depends on facts the scope
 * form does not capture ("Where variants exist"); the row stays visible and
 * a human may mark it N/A with a reason.
 */
export function evaluateRowApplicability(
  condition: string,
  scope: ApplicabilityScope
): RowApplicabilityResult {
  const text = condition.trim();
  const upper = text.toUpperCase();
  const lay: DeviceFlag[] = ["self_test", "near_patient"];

  if (!text) return { status: "applies", reason: "No condition" };

  // Professional-use rows that exclude lay / near-patient devices.
  if (
    /EXCLUDED FOR SELF-TEST|NOT NPT|NOT SELF-TEST|NOT FOR SELF-TEST/.test(upper)
  ) {
    return hasAny(scope, lay)
      ? { status: "not_applicable", reason: "Excluded for self-test / near-patient devices" }
      : /^ALL|PROFESSIONAL-USE/.test(upper)
        ? { status: "applies", reason: "Professional-use device" }
        : { status: "conditional", reason: text };
  }

  // US rows (plan 2): FDA pathway and prescription / OTC use.
  const pathway = /^(510\(K\)|DE NOVO|PMA)(?![A-Z0-9])/.exec(upper)?.[1];
  if (pathway) {
    const wanted = pathway === "510(K)" ? "510k" : pathway === "DE NOVO" ? "de_novo" : "pma";
    if (!scope.usPathway) return { status: "conditional", reason: text };
    return scope.usPathway === wanted
      ? { status: "applies", reason: `${pathway === "510(K)" ? "510(k)" : pathway === "DE NOVO" ? "De Novo" : "PMA"} pathway` }
      : { status: "not_applicable", reason: `Only for the ${pathway === "510(K)" ? "510(k)" : pathway === "DE NOVO" ? "De Novo" : "PMA"} pathway` };
  }
  if (upper === "RX" || upper === "OTC") {
    if (!scope.usUseType) return { status: "conditional", reason: text };
    const applies = scope.usUseType === "both" || scope.usUseType === upper.toLowerCase();
    return applies
      ? { status: "applies", reason: upper === "RX" ? "Prescription use" : "Over-the-counter use" }
      : { status: "not_applicable", reason: upper === "RX" ? "Only for prescription devices" : "Only for over-the-counter devices" };
  }

  if (upper.startsWith("ALL")) {
    return { status: "applies", reason: "Applies to every IVDR device" };
  }

  const classes = classesIn(text);
  if (classes.length > 0) {
    if (!scope.deviceClass) return { status: "conditional", reason: text };
    if (!classes.includes(scope.deviceClass)) {
      return { status: "not_applicable", reason: `Only class ${classes.join(", ")}` };
    }
    return /WITHIN SCOPE|WHERE/.test(upper)
      ? { status: "conditional", reason: text }
      : { status: "applies", reason: `Class ${scope.deviceClass}` };
  }

  const tags = tagsIn(text);
  if (tags.length > 0 && !upper.startsWith("WHERE")) {
    return hasAny(scope, tags)
      ? { status: "applies", reason: `Device flag: ${tags.join(", ")}` }
      : { status: "not_applicable", reason: `Needs device flag: ${tags.join(", ")}` };
  }

  return { status: "conditional", reason: text };
}
