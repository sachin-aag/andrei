import { z } from "zod";
import { activeMarkets } from "@/lib/dossier/frameworks";
import {
  DEVICE_FLAGS,
  DEVICE_CLASSES,
  FLAGS_BY_PRODUCT,
  isClassOf,
  SELF_CERTIFIED_CLASSES,
  type DeviceClass,
  type ApplicabilityScope,
  type DeviceFlag,
} from "@/lib/dossier/catalogue/scope-flags";

/**
 * Module 2 scope form: asked before files are read. These values decide
 * which slots and catalogue rows apply and become the reference values
 * for the consistency checks (C-01..C-04, C-15).
 */

export const CONFORMITY_ROUTES = [
  "Annex IX, Chapters I and III",
  "Annex IX, Chapters I, II and III",
  "Annex X and Annex XI",
  "Annex IV self-declaration (class A non-sterile)",
] as const;

/** MDR conformity assessment routes (Art. 52). */
export const MDR_CONFORMITY_ROUTES = [
  "Annex IX, Chapters I and III (QMS and technical documentation)",
  "Annex IX, Chapters I, II and III (with technical documentation assessment)",
  "Annex X and Annex XI (type examination and product conformity)",
  "Annex IV self-declaration (class I)",
] as const;

export const LEGACY_STATUSES = [
  "none",
  "directive_certificate",
  "self_declared_now_d",
  "self_declared_now_c",
  "self_declared_now_b_or_sterile_a",
  // MDR Art. 120(3) as amended by Regulation (EU) 2023/607
  "mdr_iii_iib_implantable",
  "mdr_other_certified",
] as const;

export const LEGACY_STATUSES_BY_PRODUCT: Record<"ivd" | "md", readonly Exclude<LegacyStatus, "none">[]> = {
  ivd: ["directive_certificate", "self_declared_now_d", "self_declared_now_c", "self_declared_now_b_or_sterile_a"],
  md: ["mdr_iii_iib_implantable", "mdr_other_certified"],
};
export type LegacyStatus = (typeof LEGACY_STATUSES)[number];

/** IVDR Art. 110(3a)–(3f) and MDR Art. 120(3) transition dates (Module 2 table; Reg. (EU) 2023/607). */
export const LEGACY_DEADLINES: Record<
  Exclude<LegacyStatus, "none">,
  { label: string; marketUntil: string; nbApplicationBy: string }
> = {
  directive_certificate: {
    label: "Directive 98/79/EC certificate",
    marketUntil: "2027-12-31",
    nbApplicationBy: "2025-05-26",
  },
  self_declared_now_d: {
    label: "Self-declared under 98/79/EC, now class D",
    marketUntil: "2027-12-31",
    nbApplicationBy: "2025-05-26",
  },
  self_declared_now_c: {
    label: "Self-declared under 98/79/EC, now class C",
    marketUntil: "2028-12-31",
    nbApplicationBy: "2026-05-26",
  },
  self_declared_now_b_or_sterile_a: {
    label: "Self-declared under 98/79/EC, now class B or sterile A",
    marketUntil: "2029-12-31",
    nbApplicationBy: "2027-05-26",
  },
  mdr_iii_iib_implantable: {
    label: "MDD / AIMDD certificate, class III or IIb implantable",
    marketUntil: "2027-12-31",
    nbApplicationBy: "2024-05-26",
  },
  mdr_other_certified: {
    label: "MDD certificate or Declaration of Conformity, other classes",
    marketUntil: "2028-12-31",
    nbApplicationBy: "2024-05-26",
  },
};

export const DOSSIER_PURPOSES = [
  "initial_submission",
  "nb_sampling",
  "change",
  "annual_update",
  "answer_to_findings",
] as const;
export const DOSSIER_PURPOSE_LABELS: Record<(typeof DOSSIER_PURPOSES)[number], string> = {
  initial_submission: "Initial submission",
  nb_sampling: "NB sampling",
  change: "Change notification",
  annual_update: "Annual update (PER / PSUR / SSP)",
  answer_to_findings: "Answer to NB findings",
};

const text = (max = 300) => z.string().trim().max(max).default("");
const list = (max = 50) => z.array(z.string().trim().min(1).max(200)).max(max).default([]);

export const variantSchema = z.object({
  name: text(200),
  catalogueNumber: text(100),
  udiDi: text(100),
});
export type DossierVariant = z.infer<typeof variantSchema>;

// ── US (FDA) scope, plan 2 P8 ─────────────────────────────────────────

export const US_CLASSES = ["I", "II", "III"] as const;
export type UsClass = (typeof US_CLASSES)[number];

export const US_PATHWAYS = ["510k", "de_novo", "pma", "exempt"] as const;
export type UsPathway = (typeof US_PATHWAYS)[number];
export const US_PATHWAY_LABEL: Record<UsPathway, string> = {
  "510k": "510(k) premarket notification",
  de_novo: "De Novo classification request",
  pma: "Premarket approval (PMA)",
  exempt: "510(k) exempt",
};

export const US_USE_TYPES = ["rx", "otc", "both"] as const;
export type UsUseType = (typeof US_USE_TYPES)[number];
export const US_USE_TYPE_LABEL: Record<UsUseType, string> = {
  rx: "Prescription use (21 CFR 801 Subpart D)",
  otc: "Over-the-counter use (21 CFR 801 Subpart C)",
  both: "Prescription and over-the-counter",
};

/** FDA submission numbers: 510(k) K, De Novo DEN, PMA P (six digits). */
export const FDA_SUBMISSION_NUMBER = /^(K|DEN|P)\d{6}$/;

export const predicateSchema = z.object({
  submissionNumber: z
    .string()
    .trim()
    .transform((v) => v.toUpperCase())
    .pipe(z.string().regex(/^((K|DEN|P)\d{6})?$/, "Use K123456, DEN123456 or P123456")),
  name: text(200),
  manufacturer: text(200),
});
export type UsPredicate = z.infer<typeof predicateSchema>;

export const usScopeSchema = z.object({
  deviceClass: z.enum(US_CLASSES).nullable().default(null),
  pathway: z.enum(US_PATHWAYS).nullable().default(null),
  /** Three-letter FDA product code (e.g. "MKZ"). */
  productCode: z
    .string()
    .trim()
    .transform((v) => v.toUpperCase())
    .pipe(z.string().regex(/^([A-Z]{3})?$/, "Product codes have three letters"))
    .default(""),
  /** 21 CFR classification regulation, e.g. "866.3390". */
  regulationNumber: z
    .string()
    .trim()
    .transform((v) => v.replace(/^21\s*CFR\s*/i, ""))
    .pipe(z.string().regex(/^(\d{3}\.\d{1,4})?$/, "Use the 21 CFR section, e.g. 866.3390"))
    .default(""),
  /** This submission's number, once FDA assigns it. */
  submissionNumber: z
    .string()
    .trim()
    .transform((v) => v.toUpperCase())
    .pipe(z.string().regex(/^((K|DEN|P)\d{6})?$/, "Use K123456, DEN123456 or P123456"))
    .default(""),
  predicates: z.array(predicateSchema).max(10).default([]),
  indicationsForUse: text(4000),
  useType: z.enum(US_USE_TYPES).nullable().default(null),
});
export type UsScope = z.infer<typeof usScopeSchema>;
export const EMPTY_US_SCOPE: UsScope = usScopeSchema.parse({});

export const DEVICE_TYPES = ["ivd", "md"] as const;
export const DEVICE_TYPE_LABEL: Record<(typeof DEVICE_TYPES)[number], string> = { ivd: "In vitro diagnostic (IVD)", md: "Medical device (MDR)" };
export const EU_REGULATION_LABEL: Record<(typeof DEVICE_TYPES)[number], string> = { ivd: "IVDR", md: "MDR" };

const dossierScopeObject = z.object({
  /** Device type: decides the EU regulation, the class scheme and the flags (plan 2). */
  product: z.enum(DEVICE_TYPES).default("ivd"),
  manufacturerName: text(),
  srn: text(60),
  tradeName: text(),
  basicUdiDis: list(20),
  variants: z.array(variantSchema).max(200).default([]),
  /** IVDR class (A–D) for an IVD, MDR class (I … III) for a medical device; a class of the other type reads as unset. */
  deviceClass: z.enum(DEVICE_CLASSES).nullable().default(null),
  classificationRule: text(120),
  ivrCodes: list(20),
  emdnCode: text(60),
  ivpCode: text(60),
  flags: z.array(z.enum(DEVICE_FLAGS)).default([]),
  conformityRoute: text(120),
  nbName: text(),
  nbNumber: z
    .string()
    .trim()
    .regex(/^(\d{4})?$/, "Notified body numbers have four digits")
    .default(""),
  certificateNumbers: list(20),
  certificateExpiry: z
    .string()
    .trim()
    .regex(/^(\d{4}-\d{2}-\d{2})?$/, "Use YYYY-MM-DD")
    .default(""),
  legacyStatus: z.enum(LEGACY_STATUSES).default("none"),
  legacyCertificateOrDocDate: z
    .string()
    .trim()
    .regex(/^(\d{4}-\d{2}-\d{2})?$/, "Use YYYY-MM-DD")
    .default(""),
  marketsEu: z.boolean().default(true),
  marketsUs: z.boolean().default(false),
  /** FDA fields; kept when the US market is unticked so typed data survives a toggle. */
  us: usScopeSchema.default(EMPTY_US_SCOPE),
  dossierPurpose: z.enum(DOSSIER_PURPOSES).nullable().default(null),
  languages: list(30),
});
/** A class or flag that does not belong to the device type is dropped at the boundary. */
export const dossierScopeSchema = dossierScopeObject.transform((scope) => ({
  ...scope,
  deviceClass: isClassOf(scope.product, scope.deviceClass) ? scope.deviceClass : null,
  flags: scope.flags.filter((flag) => FLAGS_BY_PRODUCT[scope.product].includes(flag)),
  legacyStatus: scope.legacyStatus === "none" || LEGACY_STATUSES_BY_PRODUCT[scope.product].includes(scope.legacyStatus as Exclude<LegacyStatus, "none">) ? scope.legacyStatus : ("none" as const),
}));
export type DossierScope = z.infer<typeof dossierScopeSchema>;

export const EMPTY_DOSSIER_SCOPE: DossierScope = dossierScopeSchema.parse({});

/** Stored scope (possibly partial / older shape) → full, validated scope. */
export function parseStoredScope(raw: unknown): DossierScope {
  const parsed = dossierScopeSchema.safeParse(raw ?? {});
  return parsed.success ? parsed.data : EMPTY_DOSSIER_SCOPE;
}

export function applicabilityScopeOf(scope: Pick<DossierScope, "product" | "deviceClass" | "flags" | "marketsEu" | "marketsUs"> & { us?: Pick<UsScope, "pathway" | "useType"> }): ApplicabilityScope {
  return {
    product: scope.product,
    deviceClass: scope.deviceClass as DeviceClass | null,
    flags: scope.flags as DeviceFlag[],
    markets: activeMarkets(scope),
    ...(scope.marketsUs ? { usPathway: scope.us?.pathway ?? null, usUseType: scope.us?.useType ?? null } : {}),
  };
}

/** Fields that must be filled before the scope can be confirmed. */
export function missingRequiredScopeFields(scope: DossierScope): string[] {
  const missing: string[] = [];
  if (!scope.manufacturerName) missing.push("Manufacturer");
  if (!scope.marketsEu && !scope.marketsUs) missing.push("Market");
  if (scope.marketsEu) {
    if (scope.basicUdiDis.length === 0) missing.push("Basic UDI-DI");
    if (!scope.deviceClass) missing.push("Class");
    if (!scope.classificationRule) missing.push("Classification rule");
    if (scope.deviceClass && !SELF_CERTIFIED_CLASSES.includes(scope.deviceClass) && !scope.nbNumber) missing.push("Notified body number");
  }
  if (scope.marketsUs) {
    if (!scope.tradeName) missing.push("Trade name");
    if (!scope.us.deviceClass) missing.push("FDA class");
    if (!scope.us.pathway) missing.push("FDA pathway");
    if (!scope.us.productCode) missing.push("Product code");
    if (scope.us.pathway !== "de_novo" && !scope.us.regulationNumber) missing.push("Regulation number");
    if (scope.us.pathway === "510k" && !scope.us.predicates.some((p) => p.submissionNumber)) missing.push("Predicate device");
  }
  return missing;
}

/** Sampling-code hint per class (MDCG 2019-13 rev.1). */
export function samplingCodeHint(deviceClass: DeviceClass | null): string {
  if (deviceClass === "IIa" || deviceClass === "IIb") return `Class ${deviceClass}: the notified body samples technical documentation per generic device group (MDR Annex IX 4.5 / Art. 52).`;
  if (deviceClass === "III") return "Class III: every device's technical documentation is assessed (Annex IX 4).";
  if (deviceClass === "I") return "Class I: self-declared (Art. 52(7)); no notified body.";
  if (deviceClass === "Is" || deviceClass === "Im" || deviceClass === "Ir") return "Notified body assesses only the sterile, measuring or reprocessing aspect (Art. 52(7)).";
  if (deviceClass === "B") return "Class B is sampled by IVR code (Reg. (EU) 2017/2185).";
  if (deviceClass === "C") return "Class C is sampled by EMDN level 3 plus IVP code.";
  if (deviceClass === "D") return "Class D: every device is assessed; record EMDN for reference.";
  if (deviceClass === "A") return "Class A non-sterile: no notified body sampling.";
  return "Pick the class first.";
}
