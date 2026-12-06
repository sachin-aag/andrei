/**
 * Reference materials catalog for design-selection biocompatibility work.
 * Flags are regulatory-durability screens (PFAS / CMR-ED / allergen / nano),
 * not a substitute for grade- and process-specific biological evaluation.
 *
 * Status notes reflect sources current to December 2026. Verify against the
 * licensed ISO 10993 copy, FDA Attachment A, and the Official Journal before filing.
 */

export type RegulatoryFlag = "red" | "amber" | "green";

export type ContactGroup =
  | "intact_skin"
  | "mucosa"
  | "breached_tissue"
  | "blood";

export type CatalogMaterial = {
  id: string;
  name: string;
  typicalUse: string;
  flag: RegulatoryFlag;
  notes: string;
  contactGroups: readonly ContactGroup[];
  alternatives?: readonly string[];
};

export const MATERIALS_CATALOG: readonly CatalogMaterial[] = [
  {
    id: "ptfe-family",
    name: "PTFE, ePTFE, FEP, PFA, ETFE, PVDF, PCTFE",
    typicalUse: "Catheter liners, grafts, sutures, membranes, heat shrink, coatings",
    flag: "red",
    notes:
      "PFAS under the EU universal restriction (RAC/SEAC 2026). Not banned yet; treat non-implantable / non-invasive uses as highest design risk. Identify a PFAS-free alternative for any 10+ year platform.",
    contactGroups: ["blood", "breached_tissue", "mucosa"],
    alternatives: [
      "Parylene (chlorinated, not fluorinated)",
      "Hydrophilic PVP or PEG coatings",
      "Silicone-based lubricity",
      "PEEK, HDPE, or PA liners",
    ],
  },
  {
    id: "pfas-process-aids",
    name: "PFPE lubricants, FKM/fluoroelastomer seals, fluorinated PPAs and slip agents",
    typicalUse: "Lubricants, gaskets, polymer processing",
    flag: "red",
    notes:
      "Easy-to-miss PFAS sources. Query suppliers; score regulatory durability in the candidate matrix even when biocompatibility data are clean.",
    contactGroups: ["blood", "breached_tissue", "mucosa", "intact_skin"],
    alternatives: ["Non-fluorinated lubricants", "Silicone seals", "Non-fluorinated PPAs"],
  },
  {
    id: "pvc-dehp",
    name: "PVC with DEHP, BBP, or DBP",
    typicalUse: "Tubing, bags",
    flag: "amber",
    notes:
      "CMR/ED above 0.1% w/w needs MDR GSPR 10.4 justification and labeling. Alternatives include DEHT, TOTM, and DINCH.",
    contactGroups: ["blood", "mucosa", "intact_skin"],
    alternatives: ["PVC with DEHT", "PVC with TOTM", "PVC with DINCH"],
  },
  {
    id: "bpa-polymers",
    name: "Polycarbonate, polysulfone, PES (BPA-based)",
    typicalUse: "Housings, connectors, filters",
    flag: "amber",
    notes: "BPA is an endocrine disruptor and SVHC — watch residual BPA and supplier declarations.",
    contactGroups: ["blood", "breached_tissue", "mucosa", "intact_skin"],
  },
  {
    id: "cocr",
    name: "CoCr alloys",
    typicalUse: "Implants, stents",
    flag: "amber",
    notes: "Cobalt is classified CMR 1B; MDR 10.4 justification required above 0.1% w/w.",
    contactGroups: ["blood", "breached_tissue"],
  },
  {
    id: "ni-alloys",
    name: "Nitinol, 316L stainless",
    typicalUse: "Stents, guidewires, instruments",
    flag: "amber",
    notes: "Nickel sensitization and release. Standard practice: justification plus corrosion and nickel-release data.",
    contactGroups: ["blood", "breached_tissue", "intact_skin"],
  },
  {
    id: "organotin",
    name: "Organotin catalysts (silicone RTV, PU)",
    typicalUse: "Adhesives, silicones",
    flag: "amber",
    notes: "SVHC-type restrictions. Prefer platinum-cured systems.",
    contactGroups: ["blood", "breached_tissue", "mucosa", "intact_skin"],
    alternatives: ["Platinum-cured silicone"],
  },
  {
    id: "silicone-cyclics",
    name: "Silicones with D4/D5/D6 residuals",
    typicalUse: "Tubing, implants",
    flag: "amber",
    notes: "Verify residual cyclics against supplier CoA and extraction data.",
    contactGroups: ["blood", "breached_tissue", "mucosa", "intact_skin"],
  },
  {
    id: "nrl",
    name: "Natural rubber latex",
    typicalUse: "Gloves, balloons",
    flag: "amber",
    notes: "Allergen labeling required where applicable.",
    contactGroups: ["intact_skin", "mucosa", "blood"],
  },
  {
    id: "antimicrobials",
    name: "Silver, nanomaterials, triclosan",
    typicalUse: "Antimicrobial coatings",
    flag: "amber",
    notes: "Nano rules (ISO 10993-22, MDR rule 19) plus biocide rules.",
    contactGroups: ["blood", "breached_tissue", "mucosa", "intact_skin"],
  },
  {
    id: "ti-family",
    name: "Ti and Ti-6Al-4V",
    typicalUse: "Implants, instruments",
    flag: "green",
    notes: "No material flag known; still verify per grade and process.",
    contactGroups: ["blood", "breached_tissue"],
  },
  {
    id: "peek",
    name: "PEEK",
    typicalUse: "Implants, liners, structural parts",
    flag: "green",
    notes: "Common PFAS-free liner/structural candidate; verify grade and sterilization.",
    contactGroups: ["blood", "breached_tissue", "mucosa"],
  },
  {
    id: "uhmwpe",
    name: "UHMWPE",
    typicalUse: "Bearings, implants",
    flag: "green",
    notes: "No material flag known; still verify per grade and process.",
    contactGroups: ["breached_tissue"],
  },
  {
    id: "pet-nylon-pe",
    name: "PET, nylon, PE/PP",
    typicalUse: "Balloons, jackets, packaging-contact parts",
    flag: "green",
    notes: "No material flag known; still verify per grade and process.",
    contactGroups: ["blood", "breached_tissue", "mucosa", "intact_skin"],
  },
  {
    id: "ceramics",
    name: "Ceramics (alumina, zirconia)",
    typicalUse: "Implants, bearings",
    flag: "green",
    notes: "No material flag known; still verify per grade and process.",
    contactGroups: ["breached_tissue"],
  },
  {
    id: "pt-ir",
    name: "Pt/Ir",
    typicalUse: "Electrodes, marker bands",
    flag: "green",
    notes: "No material flag known; still verify per grade and process.",
    contactGroups: ["blood", "breached_tissue"],
  },
  {
    id: "parylene",
    name: "Parylene",
    typicalUse: "Conformal coatings, lubricious layers",
    flag: "green",
    notes: "Chlorinated, not fluorinated — common PTFE coating alternative. Re-run chemistry and hemocompatibility after a swap.",
    contactGroups: ["blood", "breached_tissue", "mucosa"],
  },
  {
    id: "absorbables",
    name: "PLA/PGA",
    typicalUse: "Absorbable implants, sutures",
    flag: "green",
    notes: "Add degradation and toxicokinetics (ISO 10993-9, -13/-14/-15, -16).",
    contactGroups: ["breached_tissue", "blood"],
  },
  {
    id: "aliphatic-pu",
    name: "Aliphatic PU",
    typicalUse: "Catheter jackets, balloons",
    flag: "green",
    notes: "No material flag known; still verify per grade and process.",
    contactGroups: ["blood", "breached_tissue", "mucosa"],
  },
  {
    id: "pt-silicone",
    name: "Platinum-cured silicone",
    typicalUse: "Tubing, implants, seals",
    flag: "green",
    notes: "Preferred over organotin-catalyzed systems when residuals are controlled.",
    contactGroups: ["blood", "breached_tissue", "mucosa", "intact_skin"],
  },
];

export function materialsByFlag(
  flag: RegulatoryFlag
): readonly CatalogMaterial[] {
  return MATERIALS_CATALOG.filter((m) => m.flag === flag);
}

export function catalogMaterialById(
  id: string
): CatalogMaterial | undefined {
  return MATERIALS_CATALOG.find((m) => m.id === id);
}
