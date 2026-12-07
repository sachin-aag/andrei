import type { Market } from "@/lib/dossier/frameworks";

/**
 * Scope vocabulary shared by the scope form, slot applicability and the
 * Catalogue v1 applicability evaluator. Device flags mirror the catalogue's
 * `Applicability_Tags` tab (one flag per tag; CLASS A–D is `deviceClass`).
 */

export const IVDR_CLASSES = ["A", "B", "C", "D"] as const;
export type IvdrClass = (typeof IVDR_CLASSES)[number];

/** MDR classes (Annex VIII): I with its sterile / measuring / reusable-surgical sub-classes, IIa, IIb, III. */
export const MDR_CLASSES = ["I", "Is", "Im", "Ir", "IIa", "IIb", "III"] as const;
export type MdrClass = (typeof MDR_CLASSES)[number];

export const DEVICE_CLASSES = [...IVDR_CLASSES, ...MDR_CLASSES] as const;
export type DeviceClass = IvdrClass | MdrClass;

export const CLASSES_BY_PRODUCT = { ivd: IVDR_CLASSES, md: MDR_CLASSES } as const;

export function isClassOf(product: "ivd" | "md", deviceClass: string | null | undefined): deviceClass is DeviceClass {
  return Boolean(deviceClass) && (CLASSES_BY_PRODUCT[product] as readonly string[]).includes(deviceClass!);
}

/** Class I sub-classes need a notified body for their aspect (Art. 52(7)); plain class I and IVDR class A do not. */
export const SELF_CERTIFIED_CLASSES: readonly DeviceClass[] = ["A", "I"];

export const DEVICE_FLAGS = [
  "self_test",
  "near_patient",
  "companion_dx",
  "software",
  "instrument",
  "automated",
  "measuring",
  "calibrators_controls",
  "combination",
  "kit",
  "sterile",
  "biological_origin",
  "hazardous_substance",
  "radiation",
  "energy",
  "single_use",
  // MDR (plan 2, P16)
  "implantable",
  "active",
  "reusable_surgical",
  "drug_device",
  "annex_xvi",
  "nanomaterial",
  "cmr_ed",
] as const;
export type DeviceFlag = (typeof DEVICE_FLAGS)[number];

export const DEVICE_FLAG_LABELS: Record<DeviceFlag, string> = {
  self_test: "Self-test (lay user)",
  near_patient: "Near-patient testing",
  companion_dx: "Companion diagnostic",
  software: "Includes or is software",
  instrument: "Instrument / electronic component",
  automated: "Automated assay",
  measuring: "Quantitative or semi-quantitative measuring",
  calibrators_controls: "Calibrators or controls (value-assigned)",
  combination: "Used with other devices / instruments",
  kit: "Kit with separately sold components",
  sterile: "Sterile or specific microbial state",
  biological_origin: "Contains biological material",
  hazardous_substance: "Contains a hazardous substance (CLP)",
  radiation: "Emits hazardous radiation",
  energy: "Energy source / internal power",
  single_use: "Single-use claim",
  implantable: "Implantable",
  active: "Active device (energy source)",
  reusable_surgical: "Reusable surgical instrument",
  drug_device: "Contains a medicinal substance",
  annex_xvi: "No medical purpose (Annex XVI)",
  nanomaterial: "Contains nanomaterial",
  cmr_ed: "Contains CMR / endocrine-disrupting substances > 0.1 % w/w",
};

/** Medical-device wording where the IVD label does not fit (MDR Annex VIII / Annex I terms). */
const MD_FLAG_LABELS: Partial<Record<DeviceFlag, string>> = {
  measuring: "Has a measuring function (class Im)",
  sterile: "Placed on the market sterile",
  biological_origin: "Uses tissues or cells of human or animal origin",
  combination: "Used with other devices or accessories",
  software: "Includes or is software (MDSW)",
};

export function deviceFlagLabel(flag: DeviceFlag, product: "ivd" | "md"): string {
  return (product === "md" ? MD_FLAG_LABELS[flag] : undefined) ?? DEVICE_FLAG_LABELS[flag];
}

const SHARED_FLAGS: readonly DeviceFlag[] = ["software", "measuring", "combination", "sterile", "biological_origin", "single_use"];
/** Flags offered per device type: IVD flags follow the IVDR catalogue tags, MD flags the MDR annexes. */
export const FLAGS_BY_PRODUCT: Record<"ivd" | "md", readonly DeviceFlag[]> = {
  ivd: DEVICE_FLAGS.filter((f) => !["implantable", "active", "reusable_surgical", "drug_device", "annex_xvi", "nanomaterial", "cmr_ed"].includes(f)),
  md: [...SHARED_FLAGS, "implantable", "active", "reusable_surgical", "drug_device", "annex_xvi", "nanomaterial", "cmr_ed", "radiation", "energy"],
};

/** Catalogue `Applicability_Tags` spelling → flag. */
export const CATALOGUE_TAG_TO_FLAG: Record<string, DeviceFlag> = {
  "SELF-TEST": "self_test",
  NPT: "near_patient",
  "COMP-DX": "companion_dx",
  SOFTWARE: "software",
  INSTRUMENT: "instrument",
  AUTOMATED: "automated",
  MEASURING: "measuring",
  "CALIB/CTRL": "calibrators_controls",
  CALIB: "calibrators_controls",
  COMBO: "combination",
  KIT: "kit",
  STERILE: "sterile",
  "BIO-ORIGIN": "biological_origin",
  "HAZ-SUBSTANCE": "hazardous_substance",
  RADIATION: "radiation",
  ENERGY: "energy",
  INT_PWR: "energy",
  "SINGLE-USE": "single_use",
  IMPLANTABLE: "implantable",
  ACTIVE: "active",
  "REUSABLE-SURGICAL": "reusable_surgical",
  "DRUG-DEVICE": "drug_device",
  "ANNEX-XVI": "annex_xvi",
  NANO: "nanomaterial",
  "CMR-ED": "cmr_ed",
};

/** The subset of scope the applicability rules read. */
export type ApplicabilityScope = {
  /** Device type; absent means an IVD (fixtures written before plan 2's MDR track). */
  product?: "ivd" | "md";
  deviceClass: DeviceClass | null;
  flags: readonly DeviceFlag[];
  /** Markets the device is placed on; absent means the EU only (fixtures written before plan 2). */
  markets?: readonly Market[];
  /** FDA pathway, when the US market is on (decides 510(k)-only slots and rows). */
  usPathway?: "510k" | "de_novo" | "pma" | "exempt" | null;
  /** Prescription / OTC use, when the US market is on. */
  usUseType?: "rx" | "otc" | "both" | null;
};
