import { z } from "zod";
import { activeMarkets } from "@/lib/dossier/frameworks";
import {
  DEVICE_FLAGS,
  IVDR_CLASSES,
  type ApplicabilityScope,
  type DeviceFlag,
  type IvdrClass,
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

export const LEGACY_STATUSES = [
  "none",
  "directive_certificate",
  "self_declared_now_d",
  "self_declared_now_c",
  "self_declared_now_b_or_sterile_a",
] as const;
export type LegacyStatus = (typeof LEGACY_STATUSES)[number];

/** IVDR Art. 110(3a)–(3f) transition dates (Module 2 table). */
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

export const DEVICE_TYPES = ["ivd"] as const;
export const DEVICE_TYPE_LABEL: Record<(typeof DEVICE_TYPES)[number], string> = { ivd: "In vitro diagnostic (IVD)" };

export const dossierScopeSchema = z.object({
  /** Device type: decides the EU regulation, the class scheme and the flags (plan 2). */
  product: z.enum(DEVICE_TYPES).default("ivd"),
  manufacturerName: text(),
  srn: text(60),
  tradeName: text(),
  basicUdiDis: list(20),
  variants: z.array(variantSchema).max(200).default([]),
  deviceClass: z.enum(IVDR_CLASSES).nullable().default(null),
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
  dossierPurpose: z.enum(DOSSIER_PURPOSES).nullable().default(null),
  languages: list(30),
});
export type DossierScope = z.infer<typeof dossierScopeSchema>;

export const EMPTY_DOSSIER_SCOPE: DossierScope = dossierScopeSchema.parse({});

/** Stored scope (possibly partial / older shape) → full, validated scope. */
export function parseStoredScope(raw: unknown): DossierScope {
  const parsed = dossierScopeSchema.safeParse(raw ?? {});
  return parsed.success ? parsed.data : EMPTY_DOSSIER_SCOPE;
}

export function applicabilityScopeOf(scope: Pick<DossierScope, "product" | "deviceClass" | "flags" | "marketsEu" | "marketsUs">): ApplicabilityScope {
  return { deviceClass: scope.deviceClass as IvdrClass | null, flags: scope.flags as DeviceFlag[], markets: activeMarkets(scope) };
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
    if (scope.deviceClass && scope.deviceClass !== "A" && !scope.nbNumber) missing.push("Notified body number");
  }
  return missing;
}

/** Sampling-code hint per class (MDCG 2019-13 rev.1). */
export function samplingCodeHint(deviceClass: IvdrClass | null): string {
  if (deviceClass === "B") return "Class B is sampled by IVR code (Reg. (EU) 2017/2185).";
  if (deviceClass === "C") return "Class C is sampled by EMDN level 3 plus IVP code.";
  if (deviceClass === "D") return "Class D: every device is assessed; record EMDN for reference.";
  if (deviceClass === "A") return "Class A non-sterile: no notified body sampling.";
  return "Pick the class first.";
}
