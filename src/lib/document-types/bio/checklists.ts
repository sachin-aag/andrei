import type { ProductContactClass } from "./iso-matrix";

export type ChecklistItem = {
  id: string;
  text: string;
};

export const BLOOD_CONTACTING_CHECKLIST: readonly ChecklistItem[] = [
  {
    id: "blood.path",
    text: "Classify the blood path as indirect (fluid path), circulating blood, or extracorporeal, and set duration.",
  },
  {
    id: "blood.hemo",
    text: "Hemocompatibility panel per ISO 10993-4: hemolysis, complement, thrombogenicity, coagulation, platelet and leukocyte effects under simulated-use / flow.",
  },
  {
    id: "blood.pyrogen",
    text: "Pyrogenicity and bacterial endotoxin limits (LAL).",
  },
  {
    id: "blood.particulates",
    text: "Particulate evaluation (USP <788>-style), especially for coated guidewires and catheters.",
  },
  {
    id: "blood.chemistry",
    text: "Full chemical characterization and toxicological risk assessment, with coating durability and shedding.",
  },
  {
    id: "blood.implant",
    text: "For implants: implantation, chronic toxicity / carcinogenicity, and degradation.",
  },
  {
    id: "blood.eto",
    text: "Check sterilant residuals (ISO 10993-7 for EtO).",
  },
];

export const PATIENT_CONTACTING_CHECKLIST: readonly ChecklistItem[] = [
  {
    id: "patient.subcat",
    text: "Pick the sub-category: intact skin, mucosa, or breached/tissue/bone. Pick duration: ≤24 h, >24 h–30 d, or >30 d.",
  },
  {
    id: "patient.matrix",
    text: "Apply the ISO 10993-1 endpoint matrix; for intact skin in the US, check FDA Attachment G first (may waive testing for listed materials).",
  },
  {
    id: "patient.chemistry",
    text: "Chemical characterization and TRA as first-line for prolonged or long-term contact.",
  },
  {
    id: "patient.absorbable",
    text: "For absorbables: degradation and toxicokinetics (ISO 10993-16).",
  },
  {
    id: "patient.nano",
    text: "For nanomaterial content: ISO 10993-22.",
  },
];

export const NON_PATIENT_CONTACT_CHECKLIST: readonly ChecklistItem[] = [
  {
    id: "non.residue",
    text: "Process materials (mold release, cutting fluids, lubricants, cleaning agents, inks, packaging, tooling) are not assessed alone — evaluate residues on the finished device via chemical characterization.",
  },
  {
    id: "non.cleaning",
    text: "Show cleaning or residue control; consider packaging extractables after aging.",
  },
  {
    id: "non.nocontact",
    text: "Equipment or user-contact parts: document the no-contact rationale, including any gas path (ISO 18562) or fluid path.",
  },
  {
    id: "non.iec",
    text: "If operators handle the part, IEC 60601-1 clause 11.7 can still call for a biocompatibility assessment (check the edition).",
  },
  {
    id: "non.reach",
    text: "Check cleaning/disinfectant compatibility, RoHS, REACH Article 33 (SVHC > 0.1%), and CMR/ED content for MDR 10.4.",
  },
  {
    id: "non.no10993",
    text: "No ISO 10993 endpoint testing is normally needed once non-contact is justified.",
  },
];

export function checklistForClass(
  productClass: ProductContactClass | ""
): readonly ChecklistItem[] {
  switch (productClass) {
    case "blood_contacting":
      return BLOOD_CONTACTING_CHECKLIST;
    case "patient_contacting":
      return PATIENT_CONTACTING_CHECKLIST;
    case "non_patient_contact":
      return NON_PATIENT_CONTACT_CHECKLIST;
    case "":
      return [];
    default: {
      const exhaustive: never = productClass;
      return exhaustive;
    }
  }
}
