import type { DocumentType, SectionType } from "@/db/schema";
import { getCustomerPack } from "@/lib/customers/packs";
import { resolveCustomerId, type CustomerId } from "@/lib/customers/resolve";
import { cvpEquipmentTocChildren } from "@/lib/document-types/cvp/equipment-sampling";
import { cvpLegacySectionHasUserContent } from "@/lib/document-types/cvp/sections";
import { DV_SECTION_LABELS } from "@/lib/document-types/design-verification/sections";
import { GENERIC_DOCUMENT_SECTION_LABEL } from "@/lib/document-types/generic/sections";
import { demoTiptapWorkspaceSections } from "@/lib/document-templates/tiptap-sections";
import {
  BIO_SECTION_KEYS,
  BIO_SECTION_LABELS,
} from "@/lib/document-types/bio/sections";
import { VQ_SECTION_LABELS } from "@/lib/document-types/vq/sections";

/** One row in the left-rail table of contents (Word-recipe hierarchy). */
export type TableOfContentsEntry = {
  label: string;
  sectionKey?: SectionType;
  children?: TableOfContentsEntry[];
  /** Scroll target inside the section (CVP 15.1, 15.2, … cards). */
  jumpId?: string;
};

/**
 * Software DV headings from the Word recipe / export template.
 * Methods and Results nest the same subsection labels as mechanical DV even
 * though the editor keeps those children in one section (except Test Equipment).
 * Revision History is template-static (no editor section).
 */
const CONVERGENT_SOFTWARE_DV_TOC: TableOfContentsEntry[] = [
  { label: "Purpose", sectionKey: "purpose" },
  { label: "Scope", sectionKey: "scope" },
  { label: "Testers/Dates", sectionKey: "testers_dates" },
  {
    label: "Methods of Measurement",
    children: [
      { label: "Executed Protocol", sectionKey: "methods_of_measurement" },
      {
        label: "Protocol Modifications",
        sectionKey: "methods_of_measurement",
      },
      { label: "Units Under Test", sectionKey: "methods_of_measurement" },
      { label: "Test Equipment", sectionKey: "test_equipment" },
    ],
  },
  { label: "Deviations", sectionKey: "deviations" },
  {
    label: "Results and Discussion",
    children: [
      {
        label: "Data Collection Forms",
        sectionKey: "results_and_discussions",
      },
      {
        label: "Requirements Verified",
        sectionKey: "results_and_discussions",
      },
      { label: "Observations", sectionKey: "results_and_discussions" },
    ],
  },
  {
    label: "Problem or Failure Resolution",
    sectionKey: "problems_resolution",
  },
  { label: "Conclusion", sectionKey: "conclusion" },
  { label: "Revision History" },
];

/**
 * Mechanical DV numbered headings from
 * `templates/convergent-mechanical-dv-report-template.docx` (731-00008).
 */
const CONVERGENT_MECHANICAL_DV_TOC: TableOfContentsEntry[] = [
  { label: "Purpose", sectionKey: "purpose" },
  { label: "Scope", sectionKey: "scope" },
  { label: "1. Testers/Dates", sectionKey: "testers_dates" },
  {
    label: "2. Methods of Measurement",
    children: [
      { label: "2.1 Executed Protocol", sectionKey: "executed_protocol" },
      {
        label: "2.2 Protocol Deviations",
        sectionKey: "protocol_deviations",
      },
      { label: "2.3 Units Under Test", sectionKey: "units_under_test" },
      {
        label: "2.4 Test Equipment",
        sectionKey: "equipment_and_calibration",
      },
    ],
  },
  {
    label: "3. Failure/Out of Specification Forms",
    sectionKey: "failure_forms",
  },
  {
    label: "4. Results and Discussion",
    children: [
      {
        label: "4.1 Data Collection Forms",
        sectionKey: "data_collection_forms",
      },
      {
        label: "4.2 Requirements Verified",
        sectionKey: "requirements_verified",
      },
      { label: "4.3 Observations", sectionKey: "observations" },
    ],
  },
  {
    label: "5. Problem or Failure Resolution",
    sectionKey: "problems_resolution",
  },
  { label: "6. Conclusion", sectionKey: "conclusion" },
  { label: "Revision History", sectionKey: "revision_history" },
];

/**
 * Investigation DMAIC headings from the demo / MJ Word templates.
 * Analyze / Improve / Control nest the same subsection labels as the export
 * even though the editor keeps those children in one section.
 */
const INVESTIGATION_TOC: TableOfContentsEntry[] = [
  {
    label: "Define",
    sectionKey: "define",
    children: [{ label: "Details Investigation", sectionKey: "define" }],
  },
  { label: "Measure", sectionKey: "measure" },
  {
    label: "Analyze",
    sectionKey: "analyze",
    children: [
      { label: "6 M Method", sectionKey: "analyze" },
      { label: "5 Why Approach", sectionKey: "analyze" },
      { label: "Brainstorming", sectionKey: "analyze" },
      { label: "Other Tool if Any", sectionKey: "analyze" },
      { label: "Investigation Outcome", sectionKey: "analyze" },
      {
        label: "Identified Root Cause / Probable Cause",
        sectionKey: "analyze",
      },
      { label: "Impact Assessment", sectionKey: "analyze" },
    ],
  },
  {
    label: "Improve",
    sectionKey: "improve",
    children: [{ label: "Corrective Action", sectionKey: "improve" }],
  },
  {
    label: "Control",
    sectionKey: "control",
    children: [{ label: "Preventive Action", sectionKey: "control" }],
  },
  { label: "Conclusion", sectionKey: "conclusion" },
  {
    label: "Document Reviewed",
    sectionKey: "documents_reviewed",
    children: [{ label: "List of attachment", sectionKey: "attachments" }],
  },
];

/**
 * MJ quality risk assessment headings from
 * `templates/mj-quality-risk-assessment-template.docx` (SOP/DP/QA/010 F02).
 */
const QRA_TOC: TableOfContentsEntry[] = [
  { label: "A. Pre-approval (Before Implementation)" },
  {
    label: "1. Details of the Risk Assessment",
    children: [
      { label: "1.1 Objective", sectionKey: "qra_objective" },
      { label: "1.2 Scope", sectionKey: "qra_scope" },
      {
        label: "1.3 System / Equipment / Instrument Overview",
        sectionKey: "qra_overview",
      },
      { label: "1.4 Procedure", sectionKey: "qra_procedure" },
      { label: "1.5 Risk Assessment Team Members", sectionKey: "qra_team" },
      { label: "1.6 Risk Identification", sectionKey: "qra_risk_identification" },
      {
        label: "1.7 Risk Measurement by Failure Mode Effect Analysis",
        sectionKey: "qra_fmea",
      },
      { label: "1.8 Risk Assessment Approach", sectionKey: "qra_approach" },
    ],
  },
  {
    label: "2. Risk Identification and Evaluation",
    sectionKey: "qra_fmea",
  },
  {
    label: "3. Risk Communication",
    sectionKey: "qra_communication",
    children: [
      {
        label: "3.1 Summary and Conclusion (Before Implementation)",
        sectionKey: "qra_pre_conclusion",
      },
    ],
  },
  {
    label: "4. Mitigation Plan and Closure",
    sectionKey: "qra_mitigation",
    children: [
      {
        label: "4.1 New / Residual Risk",
        sectionKey: "qra_residual_risk",
      },
      {
        label: "4.2 Periodic Review of Identified Risks",
        sectionKey: "qra_periodic_review",
      },
      {
        label: "4.3 Summary and Conclusion (After Implementation)",
        sectionKey: "qra_post_conclusion",
      },
    ],
  },
  { label: "B. Revision History", sectionKey: "qra_revision_history" },
  { label: "C. Post-approval (After Implementation)" },
];

/**
 * MJ equipment lifecycle report headings from
 * `templates/mj-equipment-lifecycle-report-template.docx` (SOP/DP/QA/014 F10).
 * Approval Page is template-static (no editor section).
 */
const FIR_TOC: TableOfContentsEntry[] = [
  { label: "Description of Event", sectionKey: "fir_event_description" },
  { label: "Standard Procedures", sectionKey: "fir_standard_procedures" },
  { label: "Immediate Action Taken", sectionKey: "fir_immediate_action" },
  { label: "Initial Impact Assessment", sectionKey: "fir_initial_impact" },
  { label: "Investigation Team", sectionKey: "fir_investigation_team" },
  { label: "Investigation Tools Assigned", sectionKey: "fir_investigation_tools" },
  { label: "Chronology of the Event", sectionKey: "fir_chronology" },
  { label: "Investigation Details", sectionKey: "fir_investigation_details" },
  { label: "Historic Review", sectionKey: "fir_historic_review" },
  { label: "Root Cause / Probable Cause", sectionKey: "fir_root_cause" },
  { label: "Human Error Evaluation", sectionKey: "fir_human_error" },
  { label: "Impact Assessment", sectionKey: "fir_impact_assessment" },
  { label: "Scope Assessment", sectionKey: "fir_scope_assessment" },
  { label: "Batch Disposition", sectionKey: "fir_batch_disposition" },
  {
    label: "Correction, Corrective and Preventive Action",
    children: [
      { label: "Correction Details", sectionKey: "fir_correction" },
      { label: "Corrective Action", sectionKey: "fir_corrective_action" },
      { label: "Interim Control", sectionKey: "fir_interim_control" },
      { label: "Preventive Action", sectionKey: "fir_preventive_action" },
    ],
  },
  { label: "CAPA Effectiveness Check", sectionKey: "fir_capa_effectiveness" },
  { label: "List of Attachments", sectionKey: "fir_attachments" },
];

const ELR_TOC: TableOfContentsEntry[] = [
  { label: "1.0 Purpose", sectionKey: "elr_objective" },
  { label: "2.0 Scope", sectionKey: "elr_scope" },
  {
    label: "3.0 Observations and Results",
    children: [
      { label: "3.1 Responsibility", sectionKey: "elr_responsibilities" },
      { label: "3.2 Abbreviations", sectionKey: "elr_abbreviations" },
      {
        label: "3.3 Equipment and System Description",
        sectionKey: "elr_system_description",
      },
      {
        label: "3.4 Qualification and Periodic Re-Qualification History",
        sectionKey: "elr_qualification",
      },
      {
        label: "3.5 Process Validation Review",
        sectionKey: "elr_process_validation",
      },
      {
        label: "3.6 Cleaning Validation Review",
        sectionKey: "elr_cleaning_validation",
      },
      {
        label: "3.7 Quality Risk Assessment Review",
        sectionKey: "elr_qra_review",
      },
      {
        label: "3.8 Media Fill / Aseptic Process Simulation",
        sectionKey: "elr_media_fill",
      },
      {
        label: "3.9 Alarm Trends",
        sectionKey: "elr_alarms",
        children: [
          { label: "3.9.1 Alarm Trend Summary", sectionKey: "elr_alarms" },
        ],
      },
      { label: "3.10 Monitoring", sectionKey: "elr_monitoring" },
      {
        label: "3.11 Calibration of Associated Instruments",
        sectionKey: "elr_calibration",
      },
      {
        label: "3.12 Preventive Maintenance",
        sectionKey: "elr_preventive_maintenance",
      },
      {
        label: "3.13 Breakdowns and Trends",
        sectionKey: "elr_breakdowns",
        children: [
          {
            label: "3.13.1 Breakdown Trend Summary",
            sectionKey: "elr_breakdowns",
          },
        ],
      },
      {
        label: "3.14 QMS Records since Last Periodic Re-Qualification",
        sectionKey: "elr_qms",
      },
      { label: "3.15 Access Control", sectionKey: "elr_access_control" },
      { label: "3.16 Audit Trail Review", sectionKey: "elr_audit_trail" },
      {
        label: "3.17 Computerized System Validation Status",
        sectionKey: "elr_csv_status",
      },
    ],
  },
  {
    label: "4.0 Discrepancy / Deviations",
    sectionKey: "elr_discrepancies",
  },
  {
    label: "5.0 Summary and Conclusion",
    children: [
      {
        label: "5.1 System Trends and Patterns",
        sectionKey: "elr_system_trends",
      },
      {
        label: "5.2 Risk Assessment and Prioritized Actions",
        sectionKey: "elr_risk_actions",
      },
      { label: "5.3 Conclusion", sectionKey: "elr_conclusion" },
    ],
  },
  { label: "6.0 Recommendation", sectionKey: "elr_conclusion" },
  { label: "7.0 Attachments", sectionKey: "elr_attachments" },
  { label: "8.0 Revision History", sectionKey: "elr_revision_history" },
  { label: "9.0 Approval Page" },
];

/** Demo / MJ software DV (cover page + 10-section template). */
const DEMO_SOFTWARE_DV_TOC: TableOfContentsEntry[] = [
  { label: DV_SECTION_LABELS.cover_page, sectionKey: "cover_page" },
  { label: DV_SECTION_LABELS.purpose_scope, sectionKey: "purpose_scope" },
  { label: DV_SECTION_LABELS.references, sectionKey: "references" },
  { label: DV_SECTION_LABELS.traceability, sectionKey: "traceability" },
  { label: DV_SECTION_LABELS.test_methods, sectionKey: "test_methods" },
  { label: DV_SECTION_LABELS.test_results, sectionKey: "test_results" },
  { label: DV_SECTION_LABELS.deviations, sectionKey: "deviations" },
  { label: DV_SECTION_LABELS.conclusion, sectionKey: "conclusion" },
  { label: DV_SECTION_LABELS.approval_signoff, sectionKey: "approval_signoff" },
  { label: DV_SECTION_LABELS.appendices, sectionKey: "appendices" },
];

const BIO_TOC: TableOfContentsEntry[] = BIO_SECTION_KEYS.map((key) => ({
  label: BIO_SECTION_LABELS[key],
  sectionKey: key,
}));

const GENERIC_DOCUMENT_TOC: TableOfContentsEntry[] = [
  { label: GENERIC_DOCUMENT_SECTION_LABEL, sectionKey: "body" },
];

const VQ_TOC: TableOfContentsEntry[] = [
  { label: "Cover", sectionKey: "vq_cover" },
  { label: VQ_SECTION_LABELS.vq_section_a, sectionKey: "vq_section_a" },
  { label: VQ_SECTION_LABELS.vq_section_b, sectionKey: "vq_section_b" },
  { label: VQ_SECTION_LABELS.vq_section_c, sectionKey: "vq_section_c" },
  { label: VQ_SECTION_LABELS.vq_section_d, sectionKey: "vq_section_d" },
  { label: VQ_SECTION_LABELS.vq_section_e, sectionKey: "vq_section_e" },
  { label: VQ_SECTION_LABELS.vq_section_f, sectionKey: "vq_section_f" },
  { label: VQ_SECTION_LABELS.vq_section_g, sectionKey: "vq_section_g" },
  { label: VQ_SECTION_LABELS.vq_section_h, sectionKey: "vq_section_h" },
  { label: VQ_SECTION_LABELS.vq_section_i, sectionKey: "vq_section_i" },
  { label: VQ_SECTION_LABELS.vq_section_j, sectionKey: "vq_section_j" },
  { label: VQ_SECTION_LABELS.vq_section_k, sectionKey: "vq_section_k" },
  { label: VQ_SECTION_LABELS.vq_section_l, sectionKey: "vq_section_l" },
  { label: VQ_SECTION_LABELS.vq_section_m, sectionKey: "vq_section_m" },
  { label: VQ_SECTION_LABELS.vq_section_n, sectionKey: "vq_section_n" },
  { label: VQ_SECTION_LABELS.vq_scoring, sectionKey: "vq_scoring" },
];

/** The QAD/016/F06-00 Index page. */
const QSR_TOC: TableOfContentsEntry[] = [
  {
    label: "Introduction",
    children: [
      { label: "Objective", sectionKey: "qsr_objective" },
      { label: "Scope", sectionKey: "qsr_scope" },
      { label: "References", sectionKey: "qsr_references" },
      { label: "Acronyms and Abbreviations", sectionKey: "qsr_acronyms" },
    ],
  },
  {
    label: "Overview and Background",
    children: [
      { label: "Overview", sectionKey: "qsr_overview" },
      { label: "Background", sectionKey: "qsr_background" },
    ],
  },
  {
    label: "Qualification Lifecycle",
    children: [
      { label: "Qualification Documents", sectionKey: "qsr_qualification_documents" },
    ],
  },
  { label: "Standard Operation Procedures", sectionKey: "qsr_sops" },
  {
    label: "Requirement Traceability Matrix",
    children: [
      { label: "Process Requirements", sectionKey: "qsr_rtm_process" },
      { label: "Control Philosophy", sectionKey: "qsr_rtm_control" },
      { label: "GMP Requirements", sectionKey: "qsr_rtm_gmp" },
      { label: "Safety Requirements", sectionKey: "qsr_rtm_safety" },
      { label: "Computer System Validation Requirements", sectionKey: "qsr_rtm_csv" },
      {
        label: "Equipment / System Maintenance and Cleaning Requirements",
        sectionKey: "qsr_rtm_maintenance",
      },
    ],
  },
  {
    label: "Qualified Operating Parameter Details",
    children: [
      { label: "Volumetric Details", sectionKey: "qsr_volumetric_details" },
      { label: "Operating Range", sectionKey: "qsr_operating_range" },
      { label: "Other Details", sectionKey: "qsr_other_details" },
    ],
  },
  { label: "Conclusion", sectionKey: "qsr_conclusion" },
];

/** QAD-SOP-PS-003-F08-00 Cleaning Validation Protocol. Form numbers stay as printed. */
const CVP_TOC: TableOfContentsEntry[] = [
  { label: "1.0 Approval Signatures", sectionKey: "cvp_approvals" },
  { label: "2.0 Objective", sectionKey: "cvp_objective" },
  { label: "3.0 Scope", sectionKey: "cvp_scope" },
  { label: "4.0 Responsibilities", sectionKey: "cvp_responsibilities" },
  { label: "5.0 Background and Cleaning Procedure", sectionKey: "cvp_background" },
  { label: "6.0 Pre-requisites", sectionKey: "cvp_prerequisites" },
  {
    label: "7.0 Equipment Qualification Status",
    sectionKey: "cvp_qualification_status",
  },
  { label: "8.0 Surface Area of the Equipment", sectionKey: "cvp_surface_area" },
  { label: "9.0 Rinse Volume Calculation", sectionKey: "cvp_rinse_volume" },
  {
    label: "10.0 Maximum Allowable Carryover (MACO)",
    sectionKey: "cvp_maco",
  },
  {
    label: "11.0 Acceptance Limit Calculation (Swab and Rinse)",
    sectionKey: "cvp_acceptance_limits",
  },
  {
    label: "12.0 Cleaning Validation Methodology",
    sectionKey: "cvp_methodology",
  },
  { label: "13.0 Sampling Procedure", sectionKey: "cvp_sampling_procedure" },
  {
    label: "14.0 Determination of Swab Sample Locations",
    sectionKey: "cvp_swab_locations",
  },
  {
    label:
      "15.0 Sampling Plan, Acceptance Criteria and Cleaning Validation Results Summary",
    sectionKey: "cvp_sampling_plan",
    children: [
      {
        label: "15.1 Equipment name (Equipment No.)",
        sectionKey: "cvp_equipment_sampling",
      },
      {
        label: "15.(n+1) Nitrosamine Limits in the Rinse Samples",
        sectionKey: "cvp_nitrosamine",
      },
      {
        label: "15.(n+2) Process Line Cleaning Verification Summary",
        sectionKey: "cvp_process_line",
      },
      {
        label: "15.(n+3) Manufacturing Area Cleaning Verification",
        sectionKey: "cvp_manufacturing_area",
      },
    ],
  },
  { label: "16.0 Testing Procedure", sectionKey: "cvp_testing_procedure" },
  {
    label: "17.0 Status of Cleaning Analytical Method Validation",
    sectionKey: "cvp_method_validation",
  },
  {
    label: "18.0 Evaluation of Results and Reporting",
    sectionKey: "cvp_evaluation",
  },
  { label: "19.0 Deviations", sectionKey: "cvp_deviations" },
  { label: "20.0 Revalidation", sectionKey: "cvp_revalidation" },
  {
    label: "21.0 Overall Cleaning Results Summary & Conclusion",
    sectionKey: "cvp_overall_results",
  },
  { label: "Recommendations", sectionKey: "cvp_recommendations" },
  { label: "22.0 Abbreviations", sectionKey: "cvp_abbreviations" },
  { label: "23.0 Related Documents", sectionKey: "cvp_related_documents" },
  { label: "24.0 List of Annexures", sectionKey: "cvp_annexures" },
  { label: "25.0 History of the Document", sectionKey: "cvp_history" },
];

export function getConvergentTableOfContents(
  documentType: DocumentType
): TableOfContentsEntry[] | null {
  switch (documentType) {
    case "design_verification":
      return CONVERGENT_SOFTWARE_DV_TOC;
    case "mechanical_design_verification":
      return CONVERGENT_MECHANICAL_DV_TOC;
    default:
      return null;
  }
}

function investigationTableOfContents(
  customerId: CustomerId
): TableOfContentsEntry[] {
  const hidden = new Set(getCustomerPack(customerId).hiddenInvestigationSections);
  return pruneHiddenEntries(INVESTIGATION_TOC, hidden);
}

/** Drop entries whose editor section is hidden on this pack (e.g. MJ Conclusion). */
function pruneHiddenEntries(
  entries: readonly TableOfContentsEntry[],
  hidden: ReadonlySet<string>
): TableOfContentsEntry[] {
  const next: TableOfContentsEntry[] = [];
  for (const entry of entries) {
    if (entry.sectionKey && hidden.has(entry.sectionKey)) continue;
    const children = entry.children
      ? pruneHiddenEntries(entry.children, hidden)
      : undefined;
    if (entry.children && (!children || children.length === 0)) {
      if (!entry.sectionKey) continue;
      next.push({ label: entry.label, sectionKey: entry.sectionKey });
      continue;
    }
    next.push(
      children?.length
        ? { ...entry, children }
        : { label: entry.label, sectionKey: entry.sectionKey }
    );
  }
  return next;
}

/**
 * Word/form markers already in a label (`1.`, `1.0`, `3.9.1`, `A.`).
 * Requires a trailing dot so titles like "6 M Method" are not stripped.
 */
const EXISTING_OUTLINE_PREFIX_RE =
  /^(?:[A-Z]\.|\d+\.\d+(?:\.\d+)*|\d+\.)\s+/;

export function stripOutlinePrefix(label: string): string {
  return label.replace(EXISTING_OUTLINE_PREFIX_RE, "");
}

/**
 * Number a Contents tree: top-level `1. Title`, children `1.1 Title`,
 * grandchildren `1.1.1 Title`. Existing Word numbers are replaced so every
 * pack uses the same scheme.
 */
export function numberTableOfContents(
  entries: readonly TableOfContentsEntry[],
  parentNumber = ""
): TableOfContentsEntry[] {
  return entries.map((entry, index) => {
    const ordinal = index + 1;
    const number =
      parentNumber === "" ? String(ordinal) : `${parentNumber}.${ordinal}`;
    const title = stripOutlinePrefix(entry.label);
    const label =
      parentNumber === "" ? `${number}. ${title}` : `${number} ${title}`;
    const children = entry.children?.length
      ? numberTableOfContents(entry.children, number)
      : undefined;
    const numbered: TableOfContentsEntry = { label };
    if (entry.sectionKey != null) numbered.sectionKey = entry.sectionKey;
    if (entry.jumpId != null) numbered.jumpId = entry.jumpId;
    if (children?.length) numbered.children = children;
    return numbered;
  });
}

function reportTableOfContentsRecipe(
  documentType: DocumentType,
  customerId: CustomerId,
  liveSectionContent?: Record<string, unknown>,
  metadata?: Record<string, unknown> | null
): TableOfContentsEntry[] {
  switch (documentType) {
    case "design_verification":
      return customerId === "convergent"
        ? CONVERGENT_SOFTWARE_DV_TOC
        : DEMO_SOFTWARE_DV_TOC;
    case "mechanical_design_verification":
      return CONVERGENT_MECHANICAL_DV_TOC;
    case "investigation_report":
      return investigationTableOfContents(customerId);
    case "quality_risk_assessment":
      return QRA_TOC;
    case "biocompatibility_assessment":
      return BIO_TOC;
    case "equipment_lifecycle_report":
      return ELR_TOC;
    case "failure_investigation_report":
      return FIR_TOC;
    case "generic_document": {
      const specs = demoTiptapWorkspaceSections(
        metadata,
        liveSectionContent ? Object.keys(liveSectionContent) : undefined
      );
      if (specs) {
        return specs.map((spec) => ({
          label: spec.label,
          sectionKey: spec.key,
        }));
      }
      return GENERIC_DOCUMENT_TOC;
    }
    case "vendor_qualification":
      return VQ_TOC;
    case "qualification_summary_report":
      return QSR_TOC;
    case "cleaning_verification_protocol":
      return CVP_TOC;
    default: {
      const _exhaustive: never = documentType;
      return _exhaustive;
    }
  }
}

/**
 * Left-rail Contents outline for every document type. The Attachments |
 * Contents chrome is the same on every pack; this returns the Word recipe
 * when the type has one, otherwise the editor section list, then numbers
 * sections `1. 2. 3.` and subsections `1.1`.
 */
function withLiveCvpEquipmentSampling(
  recipe: TableOfContentsEntry[],
  liveSectionContent?: Record<string, unknown>
): TableOfContentsEntry[] {
  const live = liveSectionContent
    ? cvpEquipmentTocChildren(liveSectionContent.cvp_equipment_sampling)
    : [];
  const count = live.length;
  const nitroN = `${count + 1}`;
  const lineN = `${count + 2}`;
  const mfgN = `${count + 3}`;
  const extras: TableOfContentsEntry[] = [];
  if (cvpLegacySectionHasUserContent("cvp_pgi", liveSectionContent?.cvp_pgi)) {
    extras.push({
      label: "Potential Genotoxic Impurities Limits in the Rinse Samples",
      sectionKey: "cvp_pgi",
    });
  }
  return recipe.map((entry) => {
    if (entry.sectionKey !== "cvp_sampling_plan" || !entry.children?.length) {
      return entry;
    }
    const numberedChildren: TableOfContentsEntry[] = entry.children.flatMap(
      (child): TableOfContentsEntry[] => {
        if (child.sectionKey === "cvp_equipment_sampling") {
          return live.length > 0 ? live : [];
        }
        if (child.sectionKey === "cvp_nitrosamine") {
          return [
            {
              ...child,
              label: `15.${nitroN} Nitrosamine Limits in the Rinse Samples`,
            },
            ...extras,
          ];
        }
        if (child.sectionKey === "cvp_process_line") {
          return [
            {
              ...child,
              label: `15.${lineN} Process Line Cleaning Verification Summary`,
            },
          ];
        }
        if (child.sectionKey === "cvp_manufacturing_area") {
          return [
            {
              ...child,
              label: `15.${mfgN} Manufacturing Area Cleaning Verification`,
            },
          ];
        }
        return [child];
      }
    );
    return { ...entry, children: numberedChildren };
  });
}

export function getReportTableOfContents(
  documentType: DocumentType,
  customerId = resolveCustomerId(),
  liveSectionContent?: Record<string, unknown>,
  metadata?: Record<string, unknown> | null
): TableOfContentsEntry[] {
  const recipe = reportTableOfContentsRecipe(
    documentType,
    customerId,
    liveSectionContent,
    metadata
  );
  if (documentType === "cleaning_verification_protocol") {
    return withLiveCvpEquipmentSampling(recipe, liveSectionContent);
  }
  return numberTableOfContents(recipe);
}

/**
 * Contents headings that scroll to this section, parent before children.
 * Equipment Lifecycle Report: 3.10 Monitoring, 3.12 Preventive Maintenance,
 * 3.15 Access Control. Empty when the section is not in the outline.
 */
export function outlineLabelsForSection(
  documentType: DocumentType,
  section: SectionType,
  customerId = resolveCustomerId()
): string[] {
  const seen = new Set<string>();
  const labels: string[] = [];
  for (const entry of flattenTableOfContents(
    getReportTableOfContents(documentType, customerId)
  )) {
    if (entry.sectionKey !== section || seen.has(entry.label)) continue;
    seen.add(entry.label);
    labels.push(entry.label);
  }
  return labels;
}

/** Flatten nested TOC entries (parent before children) for tests and scroll targets. */
export function flattenTableOfContents(
  entries: readonly TableOfContentsEntry[]
): TableOfContentsEntry[] {
  const flat: TableOfContentsEntry[] = [];
  for (const entry of entries) {
    flat.push(entry);
    if (entry.children?.length) {
      flat.push(...flattenTableOfContents(entry.children));
    }
  }
  return flat;
}
