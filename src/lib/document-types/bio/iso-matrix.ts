/**
 * ISO 10993-1:2025 (6th edition) contact groups and typical endpoint matrix.
 * ● typically required, ◐ risk/duration-based, – not usually needed.
 * Confirm against ISO Annex tables and FDA Attachment A before relying on this.
 */

import type { ContactGroup } from "./materials-catalog";

export type ContactDuration = "limited" | "prolonged" | "long_term";

export type ProductContactClass =
  | "blood_contacting"
  | "patient_contacting"
  | "non_patient_contact";

export type EndpointNeed = "required" | "conditional" | "not_usual";

export type BiologicalEndpoint = {
  id: string;
  label: string;
  standard: string;
  byContact: Record<ContactGroup, EndpointNeed>;
};

export const CONTACT_GROUP_LABELS: Record<ContactGroup, string> = {
  intact_skin: "Intact skin",
  mucosa: "Intact mucosal membranes",
  breached_tissue:
    "Breached or compromised surfaces / internal tissues other than blood",
  blood: "Blood",
};

export const CONTACT_DURATION_LABELS: Record<ContactDuration, string> = {
  limited: "≤ 24 h (limited)",
  prolonged: "> 24 h to 30 days (prolonged)",
  long_term: "> 30 days (long-term)",
};

export const PRODUCT_CLASS_LABELS: Record<ProductContactClass, string> = {
  blood_contacting: "Blood-contacting",
  patient_contacting: "Patient-contacting, non-blood",
  non_patient_contact: "Non-patient / process materials",
};

export const BIOLOGICAL_ENDPOINTS: readonly BiologicalEndpoint[] = [
  {
    id: "cytotoxicity",
    label: "Cytotoxicity",
    standard: "ISO 10993-5",
    byContact: {
      intact_skin: "required",
      mucosa: "required",
      breached_tissue: "required",
      blood: "required",
    },
  },
  {
    id: "sensitization",
    label: "Sensitization",
    standard: "ISO 10993-10",
    byContact: {
      intact_skin: "required",
      mucosa: "required",
      breached_tissue: "required",
      blood: "required",
    },
  },
  {
    id: "irritation",
    label: "Irritation / intracutaneous",
    standard: "ISO 10993-23",
    byContact: {
      intact_skin: "required",
      mucosa: "required",
      breached_tissue: "required",
      blood: "required",
    },
  },
  {
    id: "pyrogenicity",
    label: "Material-mediated pyrogenicity",
    standard: "ISO 10993-11 / LAL",
    byContact: {
      intact_skin: "not_usual",
      mucosa: "not_usual",
      breached_tissue: "conditional",
      blood: "required",
    },
  },
  {
    id: "systemic",
    label: "Systemic toxicity (duration-scaled)",
    standard: "ISO 10993-11",
    byContact: {
      intact_skin: "not_usual",
      mucosa: "conditional",
      breached_tissue: "required",
      blood: "required",
    },
  },
  {
    id: "genotoxicity",
    label: "Genotoxicity",
    standard: "ISO 10993-3",
    byContact: {
      intact_skin: "not_usual",
      mucosa: "conditional",
      breached_tissue: "conditional",
      blood: "conditional",
    },
  },
  {
    id: "implantation",
    label: "Implantation",
    standard: "ISO 10993-6",
    byContact: {
      intact_skin: "not_usual",
      mucosa: "not_usual",
      breached_tissue: "conditional",
      blood: "conditional",
    },
  },
  {
    id: "hemocompatibility",
    label: "Hemocompatibility",
    standard: "ISO 10993-4",
    byContact: {
      intact_skin: "not_usual",
      mucosa: "not_usual",
      breached_tissue: "not_usual",
      blood: "required",
    },
  },
  {
    id: "chronic_carc",
    label: "Chronic toxicity / carcinogenicity",
    standard: "ISO 10993-1:2025",
    byContact: {
      intact_skin: "not_usual",
      mucosa: "conditional",
      breached_tissue: "conditional",
      blood: "conditional",
    },
  },
  {
    id: "degradation",
    label: "Degradation",
    standard: "ISO 10993-9, -13/-14/-15",
    byContact: {
      intact_skin: "not_usual",
      mucosa: "not_usual",
      breached_tissue: "conditional",
      blood: "conditional",
    },
  },
];

export const ENDPOINT_NEED_SYMBOL: Record<EndpointNeed, string> = {
  required: "●",
  conditional: "◐",
  not_usual: "–",
};

export function endpointNeedLabel(need: EndpointNeed): string {
  switch (need) {
    case "required":
      return "Typically required";
    case "conditional":
      return "Depends on duration / risk-based rationale";
    case "not_usual":
      return "Not usually needed";
    default: {
      const exhaustive: never = need;
      return exhaustive;
    }
  }
}

/** Standards map for US vs EU assessment of this module. */
export const REGIONAL_STANDARDS = {
  us: {
    framework: "FDA 2023 biocompatibility guidance, 21 CFR 820 (QMSR), 21 CFR 58 (GLP)",
    biologicalEvaluation:
      "ISO 10993-1 (2018 accepted to July 2029; 2025 partially recognized — FDA did not recognize clause 6.9 or “consumer products or” in 6.5.11.3)",
    testMethods: "ISO 10993-3, -4, -5, -6, -10, -11, -23, -12 (sample prep)",
    chemistryTox:
      "ISO 10993-17, -18 (with Amd 1), -19, -9 and -13/-14/-15; FDA chemical-analysis guidance (verify 2024 draft status)",
    sterilization: "ISO 10993-7 (EtO), ISO 11135, ISO 11137",
    riskManagement: "ISO 14971:2019",
    gasPath: "ISO 18562-1 to -4",
    restrictedSubstances: "TSCA, state PFAS laws (many carve out FDA-regulated devices)",
  },
  eu: {
    framework: "MDR 2017/745 Annex I GSPR 10 and Annex II",
    biologicalEvaluation:
      "EN ISO 10993-1 (verify harmonised edition; do not claim presumption of conformity if Part 1 is absent from the OJ list — demonstrate GSPRs and state of the art)",
    testMethods: "Same ISO 10993 series",
    chemistryTox: "Same plus SCHEER guidelines on CMR/ED and phthalates",
    sterilization: "Same",
    riskManagement: "EN ISO 14971:2019+A11:2021",
    gasPath: "Same",
    restrictedSubstances:
      "REACH (SVHC and Annex XVII), RoHS for electronics, MDR 10.4 CMR/ED, EU PFAS restriction (SEAC final opinion Nov 2026; Annex XVII vote pending)",
  },
} as const;

export const PFAS_STATUS_SUMMARY =
  "PTFE is not banned yet. RAC adopted its opinion 2 Mar 2026; SEAC final opinion 19 Nov 2026. The Commission is expected to prepare an Annex XVII draft. Default transition is ~18 months; implantable/invasive derogations were treated as justified in draft opinions but are not final. Score PFAS content as major regulatory-durability risk at design selection.";
