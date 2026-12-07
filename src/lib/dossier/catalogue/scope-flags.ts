import type { Market } from "@/lib/dossier/frameworks";

/**
 * Scope vocabulary shared by the scope form, slot applicability and the
 * Catalogue v1 applicability evaluator. Device flags mirror the catalogue's
 * `Applicability_Tags` tab (one flag per tag; CLASS A–D is `deviceClass`).
 */

export const IVDR_CLASSES = ["A", "B", "C", "D"] as const;
export type IvdrClass = (typeof IVDR_CLASSES)[number];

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
};

/** The subset of scope the applicability rules read. */
export type ApplicabilityScope = {
  deviceClass: IvdrClass | null;
  flags: readonly DeviceFlag[];
  /** Markets the device is placed on; absent means the EU only (fixtures written before plan 2). */
  markets?: readonly Market[];
  /** FDA pathway, when the US market is on (decides 510(k)-only slots and rows). */
  usPathway?: "510k" | "de_novo" | "pma" | "exempt" | null;
  /** Prescription / OTC use, when the US market is on. */
  usUseType?: "rx" | "otc" | "both" | null;
};
