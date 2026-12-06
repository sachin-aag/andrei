import type { JSONContent } from "@tiptap/core";
import { emptyDoc } from "@/lib/tiptap/rich-text";
import { seededTableDoc } from "@/lib/document-types/design-verification/sections";
import {
  BIOLOGICAL_ENDPOINTS,
  CONTACT_DURATION_LABELS,
  CONTACT_GROUP_LABELS,
  ENDPOINT_NEED_SYMBOL,
  PRODUCT_CLASS_LABELS,
  type ContactDuration,
  type ProductContactClass,
} from "./iso-matrix";
import { MATERIALS_CATALOG, type ContactGroup } from "./materials-catalog";

/**
 * Prefix every key with `bio_`. SUGGEST_TARGET_FIELD_PATTERNS is a flat map
 * shared across types; unprefixed keys already belong to other types.
 */
export const BIO_SECTION_KEYS = [
  "bio_purpose",
  "bio_device",
  "bio_contact",
  "bio_materials",
  "bio_restricted",
  "bio_bep",
  "bio_equivalence",
  "bio_chemistry",
  "bio_tox",
  "bio_candidates",
  "bio_testing",
  "bio_lifecycle",
  "bio_residual_risk",
  "bio_conclusions",
  "bio_appendices",
] as const;

export type BioSectionKey = (typeof BIO_SECTION_KEYS)[number];

export const BIO_SECTION_LABELS: Record<BioSectionKey, string> = {
  bio_purpose: "Purpose, Scope, and Document Control",
  bio_device: "Device Description and Intended Use",
  bio_contact: "Contact Categorization",
  bio_materials: "Material and Component Inventory",
  bio_restricted: "Restricted-Substance Screen",
  bio_bep: "Biological Evaluation Plan",
  bio_equivalence: "Existing Data and Equivalence",
  bio_chemistry: "Chemical Characterization Plan",
  bio_tox: "Toxicological Risk Assessment",
  bio_candidates: "Candidate Comparison Matrix",
  bio_testing: "Biological Testing Summary and Gaps",
  bio_lifecycle: "Lifecycle Effects",
  bio_residual_risk: "Residual Risk and Benefit-Risk",
  bio_conclusions: "Conclusions, Selected Design, Change Triggers",
  bio_appendices: "Appendices and References",
};

export const BIO_MATERIALS_HEADERS = [
  "Component / part",
  "Material / grade",
  "Supplier",
  "CAS / colorants / additives",
  "Contact group",
  "Regulatory flag",
  "Notes / master file",
] as const;

export const BIO_RESTRICTED_HEADERS = [
  "Substance / concern",
  "Present?",
  "Location / material",
  "% w/w if known",
  "Regulation",
  "Justification / action",
] as const;

export const BIO_BEP_HEADERS = [
  "Endpoint",
  "Standard",
  "Need (●/◐/–)",
  "Test / waive",
  "Rationale",
] as const;

export const BIO_CANDIDATE_HEADERS = [
  "Candidate material / design",
  "Biological risk",
  "Extractables profile",
  "Regulatory durability (PFAS / CMR-ED)",
  "Supply",
  "Manufacturability",
  "Cost",
  "Total / decision",
] as const;

export const BIO_CHECKLIST_HEADERS = [
  "ID",
  "Checklist item",
  "Status",
  "Evidence / notes",
] as const;

export const BIO_REVISION_HEADERS = [
  "Revision",
  "Change",
  "Date",
  "Author",
] as const;

export type BioNarrativeSection = { narrative: JSONContent };
export type BioTableSection = { table: JSONContent };
export type BioNarrativeTableSection = {
  narrative: JSONContent;
  table: JSONContent;
};

export type BioContactSection = {
  contactNature: ContactGroup | "";
  contactDuration: ContactDuration | "";
  productClass: ProductContactClass | "";
  narrative: JSONContent;
  checklist: JSONContent;
};

export type BioSectionMap = {
  bio_purpose: BioNarrativeSection;
  bio_device: BioNarrativeSection;
  bio_contact: BioContactSection;
  bio_materials: BioNarrativeTableSection;
  bio_restricted: BioNarrativeTableSection;
  bio_bep: BioNarrativeTableSection;
  bio_equivalence: BioNarrativeSection;
  bio_chemistry: BioNarrativeSection;
  bio_tox: BioNarrativeSection;
  bio_candidates: BioNarrativeTableSection;
  bio_testing: BioNarrativeTableSection;
  bio_lifecycle: BioNarrativeSection;
  bio_residual_risk: BioNarrativeSection;
  bio_conclusions: BioNarrativeSection;
  bio_appendices: BioNarrativeSection;
};

function cellText(text: string): JSONContent {
  return {
    type: "paragraph",
    content: text ? [{ type: "text", text }] : [],
  };
}

function tableFromRows(headers: readonly string[], rows: string[][]): JSONContent {
  return {
    type: "doc",
    content: [
      {
        type: "table",
        content: [
          {
            type: "tableRow",
            content: headers.map((h) => ({
              type: "tableHeader",
              content: [cellText(h)],
            })),
          },
          ...rows.map((row) => ({
            type: "tableRow" as const,
            content: row.map((text) => ({
              type: "tableCell" as const,
              content: [cellText(text)],
            })),
          })),
        ],
      },
    ],
  };
}

/** Sample intravascular catheter family BOM for demo seed. */
function seededMaterialsInventory(): JSONContent {
  const sample = [
    ["Liner", "PTFE (extruded)", "TBD", "9002-84-0", "blood", "RED", "PFAS — identify PFAS-free alt"],
    ["Jacket", "Aliphatic PU", "TBD", "—", "blood", "GREEN", ""],
    ["Marker band", "Pt/Ir 90/10", "TBD", "—", "blood", "GREEN", ""],
    ["Coating", "Hydrophilic PVP", "TBD", "—", "blood", "GREEN", "PFAS-free lubricity candidate"],
    ["Hub", "Polycarbonate (BPA-based)", "TBD", "—", "indirect blood", "AMBER", "Watch residual BPA"],
    ["Strain relief", "Platinum-cured silicone", "TBD", "—", "intact_skin", "GREEN", ""],
  ];
  return tableFromRows(BIO_MATERIALS_HEADERS, sample);
}

function seededRestrictedScreen(): JSONContent {
  const rows = [
    ["PFAS (PTFE / process aids)", "Yes", "Liner / processing", "—", "EU REACH Annex XVII (pending)", "Score RED; plan PFAS-free alternative"],
    ["CMR / endocrine disruptors", "TBD", "PC hub (BPA)", "TBD", "MDR GSPR 10.4", "Justify if ≥ 0.1% w/w"],
    ["REACH SVHC", "TBD", "—", "—", "REACH Art. 33", "Supplier declarations"],
    ["Latex", "No", "—", "—", "Labeling", ""],
    ["Nanomaterials", "No", "—", "—", "ISO 10993-22 / MDR rule 19", ""],
    ["Animal-origin material", "No", "—", "—", "MDR / ISO 22442", ""],
    ["RoHS (electronics)", "N/A", "—", "—", "RoHS", ""],
  ];
  return tableFromRows(BIO_RESTRICTED_HEADERS, rows);
}

export function seededBepMatrix(contact: ContactGroup = "blood"): JSONContent {
  const rows = BIOLOGICAL_ENDPOINTS.map((ep) => {
    const need = ep.byContact[contact];
    return [
      ep.label,
      ep.standard,
      ENDPOINT_NEED_SYMBOL[need],
      need === "not_usual" ? "Waive" : "Plan",
      need === "conditional"
        ? "Confirm against duration and FDA Attachment A"
        : need === "required"
          ? "Required for this contact group"
          : "Not usually needed for this contact group",
    ];
  });
  return tableFromRows(BIO_BEP_HEADERS, rows);
}

function seededCandidates(): JSONContent {
  const rows = [
    [
      "Keep PTFE liner (first release)",
      "Low historical risk",
      "Known fluoropolymer extractables",
      "RED — EU PFAS runway uncertain",
      "Stable",
      "Proven",
      "Low",
      "Short-term OK; long lifecycle risk",
    ],
    [
      "PEEK / HDPE liner",
      "Needs new hemo + chemistry",
      "Unknown until characterized",
      "GREEN — PFAS-free",
      "TBD",
      "Friction / particulate TBD",
      "Medium",
      "Preferred for 10+ year platform",
    ],
    [
      "Parylene coating instead of fluorinated lubricity",
      "Needs hemo + particulate",
      "Chlorinated, not fluorinated",
      "GREEN",
      "TBD",
      "Coating durability TBD",
      "Medium",
      "Strong PFAS-free coating path",
    ],
  ];
  return tableFromRows(BIO_CANDIDATE_HEADERS, rows);
}

function seededBloodChecklist(): JSONContent {
  const rows = [
    ["blood.path", "Classify blood path (indirect / circulating / extracorporeal) and duration", "Open", ""],
    ["blood.hemo", "ISO 10993-4 hemocompatibility panel under simulated use", "Open", ""],
    ["blood.pyrogen", "Pyrogenicity / LAL limits", "Open", ""],
    ["blood.particulates", "Particulate evaluation (coated devices)", "Open", ""],
    ["blood.chemistry", "Chemical characterization + TRA; coating shedding", "Open", ""],
    ["blood.implant", "Implant extras if applicable", "N/A", "Catheter — confirm"],
    ["blood.eto", "EtO residuals if EtO sterilized (ISO 10993-7)", "Open", ""],
  ];
  return tableFromRows(BIO_CHECKLIST_HEADERS, rows);
}

export const EMPTY_BIO_CONTENT: BioSectionMap = {
  bio_purpose: { narrative: emptyDoc() },
  bio_device: { narrative: emptyDoc() },
  bio_contact: {
    contactNature: "blood",
    contactDuration: "prolonged",
    productClass: "blood_contacting",
    narrative: emptyDoc(),
    checklist: seededBloodChecklist(),
  },
  bio_materials: {
    narrative: emptyDoc(),
    table: seededMaterialsInventory(),
  },
  bio_restricted: {
    narrative: emptyDoc(),
    table: seededRestrictedScreen(),
  },
  bio_bep: {
    narrative: emptyDoc(),
    table: seededBepMatrix("blood"),
  },
  bio_equivalence: { narrative: emptyDoc() },
  bio_chemistry: { narrative: emptyDoc() },
  bio_tox: { narrative: emptyDoc() },
  bio_candidates: {
    narrative: emptyDoc(),
    table: seededCandidates(),
  },
  bio_testing: {
    narrative: emptyDoc(),
    table: seededTableDoc(["Test", "Standard", "GLP?", "Status", "Gaps"]),
  },
  bio_lifecycle: { narrative: emptyDoc() },
  bio_residual_risk: { narrative: emptyDoc() },
  bio_conclusions: { narrative: emptyDoc() },
  bio_appendices: { narrative: emptyDoc() },
};

export type BioMetadata = {
  revision: string;
  deviceName: string;
  deviceFamily: string;
  indication: string;
  regulatoryTargets: string;
  evaluator: string;
  developmentPhase: string;
};

export const BIO_DEFAULT_METADATA: BioMetadata = {
  revision: "R00",
  deviceName: "",
  deviceFamily: "",
  indication: "",
  regulatoryTargets: "US FDA + EU MDR",
  evaluator: "",
  developmentPhase: "Design selection",
};

export function contactSummaryLabels(section: BioContactSection): string[] {
  const lines: string[] = [];
  if (section.contactNature) {
    lines.push(`Nature: ${CONTACT_GROUP_LABELS[section.contactNature]}`);
  }
  if (section.contactDuration) {
    lines.push(`Duration: ${CONTACT_DURATION_LABELS[section.contactDuration]}`);
  }
  if (section.productClass) {
    lines.push(`Product class: ${PRODUCT_CLASS_LABELS[section.productClass]}`);
  }
  return lines;
}

/** Catalog rows useful for appendices / reference panels. */
export function catalogReferenceRows(): string[][] {
  return MATERIALS_CATALOG.map((m) => [
    m.name,
    m.typicalUse,
    m.flag.toUpperCase(),
    m.notes,
  ]);
}
