import type { Framework } from "@/lib/dossier/frameworks";

/**
 * Module 6 cross-document checks (C-01..C-17) plus the answer key's two
 * non-C categories: COMP (single-document completeness) and LBL (label vs
 * IFU storage). Release and method are Module 6 hypotheses.
 */

export type CheckMethod =
  /** Deterministic comparison of extracted values. */
  | "rule"
  /** LLM extracts structure; a rule decides. */
  | "llm_extract_rule"
  /** LLM-assisted judgement; reported, never auto-closed. */
  | "llm_judgement";

export type CheckDefinition = {
  id: string;
  label: string;
  release: 1 | 2;
  /** Frameworks the check runs for; it runs when any of them is active (plan 2). */
  frameworks: readonly Framework[];
  /** Device types the check fits; omitted = every type. IVD-specific extraction (specimens, analytes) is IVD-only (plan 2, P22). */
  products?: readonly ("ivd" | "md")[];
  method: CheckMethod;
  /** Needs-expert findings close only with a named reviewer. */
  needsExpert: boolean;
  /** Slot keys of the documents the check compares. */
  documentSlots: readonly string[];
  /** Human description of the documents compared (Module 6 column). */
  documentsCompared: string;
};

export const DOSSIER_CHECKS: readonly CheckDefinition[] = [
  {
    id: "C-01",
    label: "Basic UDI-DI identical everywhere",
    release: 1,
    frameworks: ["ivdr", "mdr"],
    method: "rule",
    needsExpert: false,
    documentSlots: ["eu_doc", "ssp", "sscp", "device_description", "udi_register", "gspr_checklist"],
    documentsCompared: "DoC, SSP, device description, GSPR checklist header",
  },
  {
    id: "C-02",
    label: "UDI-DI list = variant table = label UDI carriers",
    release: 1,
    frameworks: ["ivdr", "mdr", "us"],
    method: "rule",
    needsExpert: false,
    documentSlots: ["udi_register", "device_description", "labels", "eu_doc"],
    documentsCompared: "UDI list in TD, variant table, labels",
  },
  {
    id: "C-03",
    label: "Device and variant names consistent",
    release: 1,
    frameworks: ["ivdr", "mdr", "us"],
    method: "rule",
    needsExpert: false,
    documentSlots: ["eu_doc", "labels", "ifu", "device_description", "ssp"],
    documentsCompared: "DoC, label, IFU, device description",
  },
  {
    id: "C-04",
    label: "Class and rule consistent",
    release: 1,
    frameworks: ["ivdr", "mdr"],
    method: "rule",
    needsExpert: false,
    documentSlots: ["eu_doc", "classification_rationale", "device_description", "ssp", "sscp"],
    documentsCompared: "DoC, classification rationale, SSP",
  },
  {
    id: "C-05",
    label: "Intended purpose elements agree",
    release: 1,
    frameworks: ["ivdr", "us"],
    products: ["ivd"],
    method: "llm_extract_rule",
    needsExpert: false,
    documentSlots: ["device_description", "intended_purpose", "ifu", "pep", "per", "ssp", "risk_management"],
    documentsCompared: "Device description, IFU, PEP/PER, SSP, risk analysis",
  },
  {
    id: "C-06",
    label: "Specimen types agree with evidence",
    release: 1,
    frameworks: ["ivdr", "us"],
    products: ["ivd"],
    method: "llm_extract_rule",
    needsExpert: false,
    documentSlots: ["ifu", "device_description", "stability", "analytical_performance", "per", "ssp"],
    documentsCompared: "IFU, device description, specimen studies, PER",
  },
  {
    id: "C-07",
    label: "Intended user and self-test / near-patient status",
    release: 1,
    frameworks: ["ivdr", "us"],
    products: ["ivd"],
    method: "llm_extract_rule",
    needsExpert: false,
    documentSlots: ["device_description", "ifu", "labels", "gspr_checklist"],
    documentsCompared: "Device description, IFU, label",
  },
  {
    id: "C-08",
    label: "Indications, contraindications, target population",
    release: 2,
    frameworks: ["ivdr"],
    products: ["ivd"],
    method: "llm_judgement",
    needsExpert: true,
    documentSlots: ["ssp", "ifu", "per", "risk_management"],
    documentsCompared: "SSP, IFU, PER, risk file",
  },
  {
    id: "C-09",
    label: "Residual risks appear as warnings and limitations",
    release: 2,
    frameworks: ["ivdr", "mdr", "us"],
    method: "llm_judgement",
    needsExpert: true,
    documentSlots: ["risk_management", "ifu", "ssp", "sscp"],
    documentsCompared: "Risk management report, IFU, SSP",
  },
  {
    id: "C-10",
    label: "Interfering substances in IFU = interference study",
    release: 2,
    frameworks: ["ivdr", "us"],
    products: ["ivd"],
    method: "llm_extract_rule",
    needsExpert: false,
    documentSlots: ["ifu", "analytical_performance"],
    documentsCompared: "IFU, analytical specificity report",
  },
  {
    id: "C-11",
    label: "Analytical performance claims match reports",
    release: 1,
    frameworks: ["ivdr", "us"],
    products: ["ivd"],
    method: "llm_extract_rule",
    needsExpert: false,
    documentSlots: ["ifu", "analytical_performance", "per", "ssp"],
    documentsCompared: "IFU, APR(s), PER, SSP",
  },
  {
    id: "C-12",
    label: "Clinical performance claims match reports",
    release: 2,
    frameworks: ["ivdr", "us"],
    products: ["ivd"],
    method: "llm_extract_rule",
    needsExpert: false,
    documentSlots: ["ifu", "clinical_performance", "per", "ssp"],
    documentsCompared: "IFU, CPR, PER, SSP",
  },
  {
    id: "C-13",
    label: "GSPR checklist pointers and N/A reasons",
    release: 1,
    frameworks: ["ivdr", "mdr"],
    method: "rule",
    needsExpert: false,
    documentSlots: ["gspr_checklist"],
    documentsCompared: "GSPR checklist vs every document",
  },
  {
    id: "C-14",
    label: "Cited revisions are current",
    release: 1,
    frameworks: ["ivdr", "mdr", "us"],
    method: "rule",
    needsExpert: false,
    documentSlots: ["dossier_index"],
    documentsCompared: "Any 'doc X rev Y' cross-reference vs the register / index",
  },
  {
    id: "C-15",
    label: "DoC matches NB and certificate",
    release: 1,
    frameworks: ["ivdr", "mdr"],
    method: "rule",
    needsExpert: false,
    documentSlots: ["eu_doc", "nb_certificate", "nb_application", "device_description", "labels"],
    documentsCompared: "DoC, NB certificate, NB application",
  },
  {
    id: "C-16",
    label: "PMS → PSUR → PER → SSP chain and dates",
    release: 2,
    frameworks: ["ivdr", "mdr"],
    method: "llm_extract_rule",
    needsExpert: false,
    documentSlots: ["pms_plan", "pms_report_psur", "pmpf", "per", "ssp", "pmcf", "cer", "sscp"],
    documentsCompared: "PMS plan, PSUR, PMPF report, PER, SSP",
  },
  {
    id: "C-17",
    label: "Metrological traceability consistent",
    release: 2,
    frameworks: ["ivdr"],
    products: ["ivd"],
    method: "llm_extract_rule",
    needsExpert: false,
    documentSlots: ["analytical_performance", "ifu", "ssp"],
    documentsCompared: "Traceability report, IFU, SSP",
  },
  {
    id: "SLOT",
    label: "Required documents present",
    release: 1,
    frameworks: ["ivdr", "mdr", "us"],
    method: "rule",
    needsExpert: false,
    documentSlots: [],
    documentsCompared: "Every slot the scope requires (Annex II / III structure)",
  },
  {
    id: "COMP",
    label: "Single-document completeness",
    release: 1,
    frameworks: ["ivdr", "us"],
    products: ["ivd"],
    method: "llm_extract_rule",
    needsExpert: false,
    documentSlots: [],
    documentsCompared: "Required content within one document",
  },
  {
    id: "LBL",
    label: "Label vs IFU storage and handling",
    release: 1,
    frameworks: ["ivdr", "mdr", "us"],
    method: "rule",
    needsExpert: false,
    documentSlots: ["labels", "ifu", "device_description"],
    documentsCompared: "Label, IFU, device description",
  },
  // ── US (FDA) checks, plan 2 ──────────────────────────────────────────
  {
    id: "US-01",
    label: "Indications for use identical on Form 3881, 510(k) summary and labelling",
    release: 2,
    frameworks: ["us"],
    method: "rule",
    needsExpert: false,
    documentSlots: ["us_indications_form", "us_510k_summary", "ifu", "intended_purpose"],
    documentsCompared: "Form 3881, 510(k) summary, package insert, device description",
  },
  {
    id: "US-02",
    label: "Predicate device identical everywhere",
    release: 2,
    frameworks: ["us"],
    method: "rule",
    needsExpert: false,
    documentSlots: ["us_cover_letter", "us_510k_summary", "us_se_comparison"],
    documentsCompared: "Cover letter, 510(k) summary, SE comparison",
  },
  {
    id: "US-03",
    label: "Product code, regulation number and class consistent",
    release: 2,
    frameworks: ["us"],
    method: "rule",
    needsExpert: false,
    documentSlots: ["us_cover_letter", "us_510k_summary", "us_se_comparison"],
    documentsCompared: "Cover letter, 510(k) summary, SE comparison",
  },
  {
    id: "US-04",
    label: "Package insert has the 21 CFR 809.10(b) elements",
    release: 2,
    frameworks: ["us"],
    products: ["ivd"],
    method: "rule",
    needsExpert: false,
    documentSlots: ["ifu"],
    documentsCompared: "Package insert",
  },
  {
    id: "US-06",
    label: "Performance claims match the study reports",
    release: 2,
    frameworks: ["us"],
    products: ["ivd"],
    method: "rule",
    needsExpert: false,
    documentSlots: ["ifu", "us_510k_summary", "us_se_comparison", "clinical_performance", "analytical_performance"],
    documentsCompared: "Package insert, 510(k) summary, SE comparison vs clinical and analytical reports",
  },
  {
    id: "US-07",
    label: "Prescription / OTC statements match the type of use",
    release: 2,
    frameworks: ["us"],
    method: "rule",
    needsExpert: false,
    documentSlots: ["labels", "ifu", "us_indications_form"],
    documentsCompared: "Labels, package insert, Form 3881",
  },
  {
    id: "US-09",
    label: "Software documentation level and cybersecurity",
    release: 2,
    frameworks: ["us"],
    method: "rule",
    needsExpert: false,
    documentSlots: ["us_software_cyber", "special_verification"],
    documentsCompared: "Software documentation, cybersecurity",
  },
  // ── MDR checks, plan 2 (P20–P21) ─────────────────────────────────────
  {
    id: "M-01",
    label: "Clinical claims in the IFU and labelling are in the CER",
    release: 2,
    frameworks: ["mdr"],
    method: "rule",
    needsExpert: false,
    documentSlots: ["ifu", "labels", "cer"],
    documentsCompared: "IFU, labels, CER",
  },
  {
    id: "M-02",
    label: "CER covers every indication and variant; equivalence (Art. 61(5))",
    release: 2,
    frameworks: ["mdr"],
    method: "rule",
    needsExpert: false,
    documentSlots: ["cer", "ifu"],
    documentsCompared: "CER, IFU, scope variants",
  },
  {
    id: "M-03",
    label: "PMCF present or justified",
    release: 2,
    frameworks: ["mdr"],
    method: "rule",
    needsExpert: false,
    documentSlots: ["pmcf", "cer", "pms_plan"],
    documentsCompared: "PMCF plan / report, CER, PMS plan",
  },
  {
    id: "M-04",
    label: "SSCP consistent with the CER and the IFU",
    release: 2,
    frameworks: ["mdr"],
    method: "rule",
    needsExpert: false,
    documentSlots: ["sscp", "cer", "ifu"],
    documentsCompared: "SSCP, CER, IFU",
  },
  {
    id: "M-05",
    label: "Materials = biological evaluation; CMR / ED justified and labelled",
    release: 2,
    frameworks: ["mdr"],
    method: "rule",
    needsExpert: false,
    documentSlots: ["device_description", "biological_evaluation", "labels"],
    documentsCompared: "Device description, biological evaluation, labels",
  },
  {
    id: "M-06",
    label: "Sterile claim and method = sterilisation validation",
    release: 2,
    frameworks: ["mdr"],
    method: "rule",
    needsExpert: false,
    documentSlots: ["labels", "ifu", "sterilisation_validation"],
    documentsCompared: "Labels, IFU, device description, sterilisation validation",
  },
  {
    id: "M-07",
    label: "Shelf life = ageing study; lifetime consistent",
    release: 2,
    frameworks: ["mdr"],
    method: "rule",
    needsExpert: false,
    documentSlots: ["shelf_life", "ifu", "labels", "implant_card", "risk_management"],
    documentsCompared: "Shelf-life study, IFU, labels, implant card, risk file, CER",
  },
  {
    id: "M-08",
    label: "Software version = software documentation",
    release: 2,
    frameworks: ["mdr"],
    method: "rule",
    needsExpert: false,
    documentSlots: ["software_lifecycle", "ifu", "labels"],
    documentsCompared: "Software lifecycle documentation, IFU, labels, DoC",
  },
  {
    id: "M-09",
    label: "Implant card and patient information (Art. 18)",
    release: 2,
    frameworks: ["mdr"],
    method: "rule",
    needsExpert: false,
    documentSlots: ["implant_card"],
    documentsCompared: "Implant card and patient information",
  },
  {
    id: "M-10",
    label: "Measuring accuracy = metrology evidence",
    release: 2,
    frameworks: ["mdr"],
    method: "rule",
    needsExpert: false,
    documentSlots: ["ifu", "measuring_accuracy"],
    documentsCompared: "IFU, measuring accuracy report",
  },
];

const CHECK_BY_ID = new Map(DOSSIER_CHECKS.map((check) => [check.id, check]));

export function getCheck(id: string): CheckDefinition | undefined {
  return CHECK_BY_ID.get(id);
}

/** Module 6 release-1 cross-document checks (excludes COMP / LBL). */
export const RELEASE_1_CHECK_IDS = DOSSIER_CHECKS.filter(
  (check) => check.release === 1 && check.id.startsWith("C-")
).map((check) => check.id);
