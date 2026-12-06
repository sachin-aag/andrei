import {
  CATALOGUE_TAG_TO_FLAG,
  type ApplicabilityScope,
  type DeviceFlag,
  type DeviceClass,
  type IvdrClass,
  MDR_CLASSES,
  type MdrClass,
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

function ivdrClassesIn(text: string): IvdrClass[] {
  const match = /\bCLASS(?:ES)?\s+([A-D](?:\s*(?:,|AND|OR|\/)\s*[A-D])*)\b/i.exec(text);
  if (!match) return [];
  return [...new Set(match[1].toUpperCase().match(/[A-D]/g) ?? [])] as IvdrClass[];
}

const MDR_CLASS_TOKEN = /^(III|IIB|IIA|IS|IM|IR|I)$/i;
const MDR_CLASS_BY_TOKEN: Record<string, MdrClass> = { III: "III", IIB: "IIb", IIA: "IIa", IS: "Is", IM: "Im", IR: "Ir", I: "I" };

/**
 * MDR classes in a condition ("CLASS III", "CLASS IIA, IIB, III",
 * "CLASS IIA-III"). A range takes every class between its ends in
 * MDR_CLASSES order (the class I sub-classes sit between I and IIa).
 */
export function mdrClassesIn(text: string): MdrClass[] {
  const match = /\bCLASS(?:ES)?\s+((?:III|IIB|IIA|IS|IM|IR|I)(?:\s*(?:,|AND|OR|\/|-|–)\s*(?:III|IIB|IIA|IS|IM|IR|I))*)(?![A-Z])/i.exec(text);
  if (!match) return [];
  const out = new Set<MdrClass>();
  for (const part of match[1].split(/\s*(?:,|AND|OR|\/)\s*/i)) {
    const range = part.split(/\s*[-–]\s*/).filter((t) => MDR_CLASS_TOKEN.test(t)).map((t) => MDR_CLASS_BY_TOKEN[t.toUpperCase()]!);
    if (range.length === 2) {
      const [from, to] = range.map((c) => MDR_CLASSES.indexOf(c));
      for (let i = from!; i <= to!; i += 1) out.add(MDR_CLASSES[i]!);
    } else range.forEach((c) => out.add(c));
  }
  return [...out];
}

function classesIn(text: string, product: "ivd" | "md"): DeviceClass[] {
  return product === "md" ? mdrClassesIn(text) : ivdrClassesIn(text);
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

  // Device-type rows (plan 2, P22): "IVD" (21 CFR 809.10) or "MD" (21 CFR 801), optionally followed by a condition.
  const typed = /^(IVD|MD)\b[;,]?\s*/.exec(upper);
  if (typed) {
    const wanted = typed[1] === "IVD" ? "ivd" : "md";
    if ((scope.product ?? "ivd") !== wanted) return { status: "not_applicable", reason: wanted === "ivd" ? "IVDs only" : "Medical devices other than IVDs only" };
    const rest = text.slice(typed[0].length);
    return rest ? evaluateRowApplicability(rest, scope) : { status: "applies", reason: wanted === "ivd" ? "IVD" : "Medical device" };
  }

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
    return { status: "applies", reason: `Applies to every ${scope.product === "md" ? "MDR" : "IVDR"} device` };
  }

  // "IMPLANTABLE OR CLASS III" (MDR SSCP, Art. 61(4)): a set flag applies the row whatever the class.
  if (/\bOR\b/.test(upper)) {
    const orTags = tagsIn(text);
    if (orTags.length > 0 && hasAny(scope, orTags)) return { status: "applies", reason: `Device flag: ${orTags.join(", ")}` };
  }

  const classes = classesIn(text, scope.product ?? "ivd");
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
