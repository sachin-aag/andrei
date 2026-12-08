import type { Market } from "@/lib/dossier/frameworks";
import type {
  ApplicabilityScope,
  DeviceFlag,
  DeviceClass,
} from "@/lib/dossier/catalogue/scope-flags";

/**
 * Module 2 v1 slot taxonomy: 28 scored slots in nine groups plus the
 * unscored "QMS / not TD" slot. Slots are multi-label: a file can fill
 * several, and a slot can need several files.
 */

export const SLOT_GROUPS = [
  "admin",
  "identity",
  "labelling",
  "design_manufacturing",
  "gspr",
  "risk",
  "verification",
  "performance_evaluation",
  "post_market",
  "us_submission",
  "other",
] as const;
export type SlotGroup = (typeof SLOT_GROUPS)[number];

export const SLOT_GROUP_LABELS: Record<SlotGroup, string> = {
  admin: "Admin",
  identity: "Identity",
  labelling: "Labelling",
  design_manufacturing: "Design and manufacturing",
  gspr: "GSPR",
  risk: "Risk",
  verification: "Verification",
  performance_evaluation: "Performance evaluation",
  post_market: "Post-market",
  us_submission: "US submission",
  other: "Other",
};

export type SlotApplicability = {
  /** Classes the slot applies to; omitted = every class. */
  classes?: readonly DeviceClass[];
  /** With `classes`: the slot also applies, whatever the class, when one of these flags is set (SSCP: class III or implantable). */
  orFlags?: readonly DeviceFlag[];
  /** Device types the slot belongs to; omitted = every type (plan 2, P17). */
  products?: readonly ("ivd" | "md")[];
  /** Applies only when at least one of these flags is set. */
  anyFlag?: readonly DeviceFlag[];
  /**
   * The slot exists only when the dossier holds a matching document (NB
   * findings, FDA letters). Never reported missing.
   */
  onlyWhenPresent?: boolean;
  /** Markets the slot belongs to; omitted = every market (plan 2). */
  markets?: readonly Market[];
  /** FDA pathways the slot applies to (US slots); omitted = every pathway. */
  usPathways?: readonly NonNullable<ApplicabilityScope["usPathway"]>[];
};

export type SlotDefinition = {
  key: string;
  group: SlotGroup;
  label: string;
  /** Queue/report ordering: lower = higher impact (Module 2 core slots first). */
  impact: number;
  /** Unscored slots hold reference material (QMS / not TD). */
  scored: boolean;
  applicability?: SlotApplicability;
  /** Filename / title phrases the rule classifier matches (lower-case). */
  keywords: readonly string[];
};

const CORE = 1;
const HIGH = 2;
const NORMAL = 3;
const LOW = 4;

export const DOSSIER_SLOTS: readonly SlotDefinition[] = [
  // Admin (5)
  {
    key: "dossier_index",
    group: "admin",
    label: "Dossier index / table of contents",
    impact: HIGH,
    scored: true,
    keywords: ["document index", "table of contents", "documentation index", "document register"],
  },
  {
    key: "nb_application",
    group: "admin",
    label: "NB application form",
    impact: NORMAL,
    scored: true,
    applicability: { markets: ["eu"], classes: ["B", "C", "D", "Is", "Im", "Ir", "IIa", "IIb", "III"] },
    keywords: ["application form", "nb application"],
  },
  {
    key: "nb_certificate",
    group: "admin",
    label: "NB certificate(s)",
    impact: HIGH,
    scored: true,
    applicability: { markets: ["eu"], classes: ["B", "C", "D", "Is", "Im", "Ir", "IIa", "IIb", "III"] },
    keywords: ["certificate", "ec certificate", "eu certificate"],
  },
  {
    key: "nb_findings",
    group: "admin",
    label: "NB findings / deficiency list",
    impact: HIGH,
    scored: true,
    applicability: { markets: ["eu"], onlyWhenPresent: true },
    keywords: ["deficiency", "nb findings", "nonconformit", "technical documentation assessment report"],
  },
  {
    key: "fda_ai_letter",
    group: "admin",
    label: "FDA AI request letter / response",
    impact: NORMAL,
    scored: true,
    applicability: { onlyWhenPresent: true, markets: ["us"] },
    keywords: ["additional information", "ai request", "deficiency letter", "ai letter"],
  },
  // Identity (5)
  {
    key: "device_description",
    group: "identity",
    label: "Device description",
    impact: HIGH,
    scored: true,
    keywords: ["device description", "product description", "specification"],
  },
  {
    key: "udi_register",
    group: "identity",
    label: "Basic UDI-DI and UDI-DI register / variant list",
    impact: HIGH,
    scored: true,
    keywords: ["udi", "variant list", "variants", "device identification"],
  },
  {
    key: "intended_purpose",
    group: "identity",
    label: "Intended purpose",
    impact: HIGH,
    scored: true,
    keywords: ["intended purpose", "intended use"],
  },
  {
    key: "classification_rationale",
    group: "identity",
    label: "Qualification and classification rationale",
    impact: HIGH,
    scored: true,
    applicability: { markets: ["eu"] },
    keywords: ["classification", "qualification"],
  },
  {
    key: "accessories_generations",
    group: "identity",
    label: "Accessories, previous generations",
    impact: LOW,
    scored: true,
    applicability: { markets: ["eu"] },
    keywords: ["accessor", "previous generation", "similar devices", "combination"],
  },
  // Labelling (4)
  {
    key: "labels",
    group: "labelling",
    label: "Labels",
    impact: HIGH,
    scored: true,
    keywords: ["label", "artwork", "carton"],
  },
  {
    key: "ifu",
    group: "labelling",
    label: "IFU (per language)",
    impact: CORE,
    scored: true,
    keywords: ["instructions for use", "ifu", "package insert", "kit handbook", "handbook"],
  },
  {
    key: "eu_doc",
    group: "labelling",
    label: "EU declaration of conformity",
    impact: CORE,
    scored: true,
    applicability: { markets: ["eu"] },
    keywords: ["declaration of conformity", "eu doc", "doc_"],
  },
  {
    key: "ssp",
    group: "labelling",
    label: "SSP",
    impact: HIGH,
    scored: true,
    applicability: { products: ["ivd"], markets: ["eu"], classes: ["C", "D"] },
    keywords: ["summary of safety and performance", "ssp"],
  },
  // Design and manufacturing (2)
  {
    key: "design",
    group: "design_manufacturing",
    label: "Design, critical ingredients, algorithm",
    impact: NORMAL,
    scored: true,
    applicability: { markets: ["eu"] },
    keywords: ["design", "critical ingredient", "algorithm", "bill of materials"],
  },
  {
    key: "manufacturing",
    group: "design_manufacturing",
    label: "Manufacturing description and sites",
    impact: NORMAL,
    scored: true,
    applicability: { markets: ["eu"] },
    keywords: ["manufacturing", "production", "site list", "process validation"],
  },
  // GSPR (1)
  {
    key: "gspr_checklist",
    group: "gspr",
    label: "GSPR checklist",
    impact: CORE,
    scored: true,
    applicability: { markets: ["eu"] },
    keywords: ["gspr", "general safety and performance", "essential requirements"],
  },
  // Risk (1)
  {
    key: "risk_management",
    group: "risk",
    label: "Benefit-risk analysis; risk management plan, file and report",
    impact: CORE,
    scored: true,
    keywords: ["risk management", "risk analysis", "benefit-risk", "fmea", "hazard analysis"],
  },
  // Verification (3)
  {
    key: "analytical_performance",
    group: "verification",
    label: "Analytical performance reports (by characteristic)",
    impact: HIGH,
    scored: true,
    applicability: { products: ["ivd"] },
    keywords: ["analytical performance", "analytical sensitivity", "precision", "limit of detection", "interference", "cross-reactivity"],
  },
  {
    key: "stability",
    group: "verification",
    label: "Specimen stability; device stability",
    impact: NORMAL,
    scored: true,
    applicability: { products: ["ivd"] },
    keywords: ["stability", "shelf life", "shelf-life"],
  },
  {
    key: "special_verification",
    group: "verification",
    label: "Software V&V; sterilisation; biological origin; combination use",
    impact: NORMAL,
    scored: true,
    applicability: {
      products: ["ivd"],
      anyFlag: ["software", "sterile", "biological_origin", "combination", "instrument", "energy", "radiation"],
    },
    keywords: ["software", "verification and validation", "sterilisation", "sterilization", "biological origin", "emc", "electrical safety", "usability"],
  },
  // Performance evaluation (4)
  {
    key: "pep",
    group: "performance_evaluation",
    label: "Performance evaluation plan (PEP)",
    impact: HIGH,
    scored: true,
    applicability: { products: ["ivd"], markets: ["eu"] },
    keywords: ["performance evaluation plan", "pep"],
  },
  {
    key: "scientific_validity",
    group: "performance_evaluation",
    label: "Scientific validity report",
    impact: HIGH,
    scored: true,
    applicability: { products: ["ivd"], markets: ["eu"] },
    keywords: ["scientific validity"],
  },
  {
    key: "clinical_performance",
    group: "performance_evaluation",
    label: "Clinical performance report / CPSP / study reports",
    impact: HIGH,
    scored: true,
    applicability: { products: ["ivd"] },
    keywords: ["clinical performance", "cpsp", "clinical study", "performance study report"],
  },
  {
    key: "per",
    group: "performance_evaluation",
    label: "Performance evaluation report (PER)",
    impact: CORE,
    scored: true,
    applicability: { products: ["ivd"], markets: ["eu"] },
    keywords: ["performance evaluation report", "per"],
  },
  // Post-market (3)
  {
    key: "pms_plan",
    group: "post_market",
    label: "PMS plan",
    impact: HIGH,
    scored: true,
    applicability: { markets: ["eu"] },
    keywords: ["post-market surveillance plan", "pms plan", "post market surveillance plan"],
  },
  {
    key: "pmpf",
    group: "post_market",
    label: "PMPF plan / PMPF evaluation report",
    impact: NORMAL,
    scored: true,
    applicability: { products: ["ivd"], markets: ["eu"] },
    keywords: ["pmpf", "post-market performance follow-up"],
  },
  {
    key: "pms_report_psur",
    group: "post_market",
    label: "PMS report (A, B) / PSUR (C, D)",
    impact: NORMAL,
    scored: true,
    applicability: { markets: ["eu"] },
    keywords: ["psur", "periodic safety update", "pms report", "post-market surveillance report"],
  },
  // MDR (plan 2, P17): medical-device evidence that has no IVD counterpart slot
  {
    key: "sscp",
    group: "labelling",
    label: "Summary of safety and clinical performance (SSCP)",
    impact: HIGH,
    scored: true,
    applicability: { products: ["md"], markets: ["eu"], classes: ["III"], orFlags: ["implantable"] },
    keywords: ["summary of safety and clinical performance", "sscp"],
  },
  {
    key: "implant_card",
    group: "labelling",
    label: "Implant card and patient information (Art. 18)",
    impact: HIGH,
    scored: true,
    applicability: { products: ["md"], markets: ["eu"], anyFlag: ["implantable"] },
    keywords: ["implant card", "patient information leaflet"],
  },
  {
    key: "preclinical_testing",
    group: "verification",
    label: "Bench and pre-clinical testing",
    impact: HIGH,
    scored: true,
    applicability: { products: ["md"] },
    keywords: ["bench test", "pre-clinical", "preclinical", "design verification", "performance testing"],
  },
  {
    key: "biological_evaluation",
    group: "verification",
    label: "Biological evaluation (ISO 10993-1)",
    impact: HIGH,
    scored: true,
    applicability: { products: ["md"] },
    keywords: ["biological evaluation", "biocompatibility", "iso 10993"],
  },
  {
    key: "sterilisation_validation",
    group: "verification",
    label: "Sterilisation and sterile packaging validation",
    impact: HIGH,
    scored: true,
    applicability: { products: ["md"], anyFlag: ["sterile"] },
    keywords: ["sterilisation validation", "sterilization validation", "sterile barrier", "packaging validation"],
  },
  {
    key: "shelf_life",
    group: "verification",
    label: "Shelf life and ageing studies",
    impact: NORMAL,
    scored: true,
    applicability: { products: ["md"] },
    keywords: ["shelf life", "shelf-life", "accelerated ageing", "accelerated aging", "real-time ageing"],
  },
  {
    key: "software_lifecycle",
    group: "verification",
    label: "Software lifecycle documentation (IEC 62304)",
    impact: HIGH,
    scored: true,
    applicability: { products: ["md"], anyFlag: ["software"] },
    keywords: ["iec 62304", "software lifecycle", "software verification", "software validation"],
  },
  {
    key: "usability",
    group: "verification",
    label: "Usability engineering file (IEC 62366-1)",
    impact: NORMAL,
    scored: true,
    applicability: { products: ["md"] },
    keywords: ["usability", "human factors", "iec 62366"],
  },
  {
    key: "measuring_accuracy",
    group: "verification",
    label: "Measuring function accuracy (Annex I 15)",
    impact: NORMAL,
    scored: true,
    applicability: { products: ["md"], anyFlag: ["measuring"] },
    keywords: ["measuring accuracy", "metrology", "measuring function"],
  },
  {
    key: "cep",
    group: "performance_evaluation",
    label: "Clinical evaluation plan (CEP)",
    impact: HIGH,
    scored: true,
    applicability: { products: ["md"], markets: ["eu"] },
    keywords: ["clinical evaluation plan", "cep"],
  },
  {
    key: "cer",
    group: "performance_evaluation",
    label: "Clinical evaluation report (CER)",
    impact: CORE,
    scored: true,
    applicability: { products: ["md"], markets: ["eu"] },
    keywords: ["clinical evaluation report", "cer"],
  },
  {
    key: "pmcf",
    group: "post_market",
    label: "PMCF plan / PMCF evaluation report",
    impact: NORMAL,
    scored: true,
    applicability: { products: ["md"], markets: ["eu"] },
    keywords: ["pmcf", "post-market clinical follow-up"],
  },
  // US submission (plan 2, P9): FDA-only parts of a 510(k) / De Novo / PMA
  {
    key: "us_cover_letter",
    group: "us_submission",
    label: "Cover letter / eSTAR",
    impact: HIGH,
    scored: true,
    applicability: { markets: ["us"] },
    keywords: ["cover letter", "estar"],
  },
  {
    key: "us_indications_form",
    group: "us_submission",
    label: "Indications for use (Form FDA 3881)",
    impact: CORE,
    scored: true,
    applicability: { markets: ["us"] },
    keywords: ["form 3881", "fda 3881", "indications for use"],
  },
  {
    key: "us_510k_summary",
    group: "us_submission",
    label: "510(k) summary or statement",
    impact: CORE,
    scored: true,
    applicability: { markets: ["us"], usPathways: ["510k"] },
    keywords: ["510(k) summary", "510k summary", "510(k) statement"],
  },
  {
    key: "us_se_comparison",
    group: "us_submission",
    label: "Substantial equivalence comparison",
    impact: CORE,
    scored: true,
    applicability: { markets: ["us"], usPathways: ["510k"] },
    keywords: ["substantial equivalence", "predicate comparison", "se comparison"],
  },
  {
    key: "us_truthful_accurate",
    group: "us_submission",
    label: "Truthful and accurate statement",
    impact: NORMAL,
    scored: true,
    applicability: { markets: ["us"], usPathways: ["510k"] },
    keywords: ["truthful and accurate"],
  },
  {
    key: "us_software_cyber",
    group: "us_submission",
    label: "Software documentation and cybersecurity",
    impact: NORMAL,
    scored: true,
    applicability: { markets: ["us"], anyFlag: ["software"] },
    keywords: ["cybersecurity", "software documentation", "sbom", "level of concern", "documentation level"],
  },
  // Unscored
  {
    key: "qms_not_td",
    group: "other",
    label: "QMS / not TD",
    impact: LOW,
    scored: false,
    keywords: ["sop", "procedure", "training", "quality manual"],
  },
];

export type DossierSlotKey = (typeof DOSSIER_SLOTS)[number]["key"];

const SLOT_BY_KEY = new Map(DOSSIER_SLOTS.map((slot) => [slot.key, slot]));

export function getSlot(key: string): SlotDefinition | undefined {
  return SLOT_BY_KEY.get(key);
}

/**
 * The slot's label, or the key in words when this build does not know it
 * (a file classified by a newer catalogue): never show `software_lifecycle`.
 */
export function slotDisplayLabel(key: string): string {
  const known = SLOT_BY_KEY.get(key)?.label;
  if (known) return known;
  const words = key.replace(/[_-]+/g, " ").trim();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

export function isSlotKey(key: string): boolean {
  return SLOT_BY_KEY.has(key);
}

export const SCORED_SLOTS = DOSSIER_SLOTS.filter((slot) => slot.scored);

/**
 * PMS report vs PSUR is one Module 2 slot whose label depends on class.
 * Kept as a display helper so the slot key stays stable.
 */
export function slotLabelForScope(
  slot: SlotDefinition,
  scope: ApplicabilityScope
): string {
  if (slot.key !== "pms_report_psur" || !scope.deviceClass) return slot.key === "pms_report_psur" && scope.product === "md" ? "PMS report (I) / PSUR (IIa, IIb, III)" : slot.label;
  // IVDR Art. 80 / 81 (PSUR for C, D); MDR Art. 85 / 86 (PSUR for IIa and above).
  return ["C", "D", "IIa", "IIb", "III"].includes(scope.deviceClass) ? "PSUR" : "PMS report";
}

export type SlotApplicabilityResult =
  | "required"
  /** Shown only if a document claims it (NB findings, FDA letters). */
  | "if_present"
  | "not_applicable";

export function slotApplicability(
  slot: SlotDefinition,
  scope: ApplicabilityScope
): SlotApplicabilityResult {
  const rule = slot.applicability;
  if (!slot.scored) return "if_present";
  if (!rule) return "required";
  const markets = scope.markets ?? ["eu"];
  if (rule.markets && !rule.markets.some((market) => markets.includes(market))) return "not_applicable";
  if (rule.products && !rule.products.includes(scope.product ?? "ivd")) return "not_applicable";
  if (rule.onlyWhenPresent) return "if_present";
  if (rule.usPathways && scope.usPathway && !rule.usPathways.includes(scope.usPathway)) return "not_applicable";
  const flagOverride = rule.orFlags?.some((flag) => scope.flags.includes(flag)) ?? false;
  if (rule.classes && !flagOverride && markets.includes("eu") && scope.deviceClass && !rule.classes.includes(scope.deviceClass)) {
    return "not_applicable";
  }
  if (rule.anyFlag && !rule.anyFlag.some((flag) => scope.flags.includes(flag))) {
    return "not_applicable";
  }
  return "required";
}

/** Required slots for a scope, sorted by impact then taxonomy order. */
export function requiredSlots(scope: ApplicabilityScope): SlotDefinition[] {
  return DOSSIER_SLOTS.filter(
    (slot) => slotApplicability(slot, scope) === "required"
  ).sort((a, b) => a.impact - b.impact);
}
