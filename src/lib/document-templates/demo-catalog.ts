import type { DocumentType } from "@/db/schema";
import {
  APPROVED_SUPPLIER_LIST_SECTIONS,
  BIOLOGICAL_EVALUATION_PLAN_SECTIONS,
  CAPA_SECTIONS,
  CHANGE_CONTROL_SECTIONS,
  CHEMICAL_CHARACTERIZATION_REPORT_SECTIONS,
  DESIGN_SPECS_SECTIONS,
  DFMEA_SECTIONS,
  DHF_DMR_TRANSFER_SECTIONS,
  DOCUMENT_TEMPLATE_TRANSFER_SECTIONS,
  EQUIPMENT_QUALIFICATION_PLAN_SECTIONS,
  EQUIPMENT_QUALIFICATION_REPORT_SECTIONS,
  PROCESS_FLOW_DIAGRAM_SECTIONS,
  RISK_FILE_TRANSFER_SECTIONS,
  SUPPLIER_CONTROL_PROCEDURE_SECTIONS,
  SUPPLIER_RISK_CLASSIFICATION_SECTIONS,
  USER_REQUIREMENTS_SECTIONS,
  type DemoTiptapSection,
} from "./tiptap-sections";

export const DEMO_TEMPLATE_SECTION_IDS = [
  "supply_chain",
  "design",
  "operations",
  "quality",
  "ma_integration",
  "biocompatibility",
] as const;

export type DemoTemplateSectionId = (typeof DEMO_TEMPLATE_SECTION_IDS)[number];

export type DemoTemplateSection = {
  id: DemoTemplateSectionId;
  title: string;
  subtitle: string;
};

export const DEMO_TEMPLATE_SECTIONS: readonly DemoTemplateSection[] = [
  {
    id: "supply_chain",
    title: "Supply Chain",
    subtitle:
      "Vendor qualification, supplier documentation, and demand and supply planning",
  },
  {
    id: "design",
    title: "Design",
    subtitle: "Product design inputs, outputs, verification, and validation",
  },
  {
    id: "operations",
    title: "Operations",
    subtitle: "Process development, equipment, and manufacturing transfer",
  },
  {
    id: "quality",
    title: "Quality",
    subtitle: "CAPA, deviations, and change control",
  },
  {
    id: "ma_integration",
    title: "M&A Integration",
    subtitle:
      "Post-acquisition transfer of QMS documents, design files, and manufacturing records",
  },
  {
    id: "biocompatibility",
    title: "Biocompatibility",
    subtitle:
      "Design-selection material assessment, ISO 10993 biological evaluation, and restricted-substance screens",
  },
];

export type DemoDocumentTemplate = {
  id: string;
  section: DemoTemplateSectionId;
  title: string;
  description: string;
  documentType: DocumentType;
  documentNoPlaceholder?: string;
  /** Seeded into a generic document body. Omit for structured types. */
  outlineMarkdown?: string;
  /**
   * Complete gallery templates: one blank TipTap box per section (MJ IR
   * shape). Omit for incomplete outlines and structured document types.
   */
  tiptapSections?: readonly DemoTiptapSection[];
  /** Thumbnail lines when there is no outline to parse. */
  previewLines?: readonly string[];
  /** Hidden from section grids (header actions such as Blank document). */
  listed?: boolean;
  /** Full, ready-to-draft TipTap template with clean Word export. */
  complete?: boolean;
  /** Opens a viewing page instead of the create-report dialog. */
  viewerHref?: string;
};

function headings(markdown: string, limit = 5): string[] {
  const lines: string[] = [];
  for (const line of markdown.split("\n")) {
    const match = line.match(/^#{1,3}\s+(.*)$/);
    if (!match?.[1]) continue;
    lines.push(match[1].trim());
    if (lines.length >= limit) break;
  }
  return lines;
}

export function templatePreviewLines(
  template: DemoDocumentTemplate
): readonly string[] {
  if (template.previewLines && template.previewLines.length > 0) {
    return template.previewLines;
  }
  if (template.tiptapSections && template.tiptapSections.length > 0) {
    return template.tiptapSections.slice(0, 5).map((section) => section.label);
  }
  if (template.outlineMarkdown) {
    const fromOutline = headings(template.outlineMarkdown);
    if (fromOutline.length > 0) return fromOutline;
  }
  return [template.title];
}

const SUPPLIER_CONTROL_PROCEDURE: DemoDocumentTemplate = {
  id: "supplier-control-procedure",
  section: "supply_chain",
  title: "Supplier Control Procedure",
  description:
    "Foundation SOP that defines how every other supply-chain document is used.",
  documentType: "generic_document",
  documentNoPlaceholder: "e.g. SOP-SC-001",
  complete: true,
  tiptapSections: SUPPLIER_CONTROL_PROCEDURE_SECTIONS,
};

const SUPPLIER_RISK_CLASSIFICATION: DemoDocumentTemplate = {
  id: "supplier-risk-classification",
  section: "supply_chain",
  title: "Supplier Risk Classification",
  description:
    "Criticality assessment that drives audit frequency, inspection levels, and agreement requirements.",
  documentType: "generic_document",
  documentNoPlaceholder: "e.g. SRC-2026-001",
  complete: true,
  tiptapSections: SUPPLIER_RISK_CLASSIFICATION_SECTIONS,
};

const APPROVED_SUPPLIER_LIST: DemoDocumentTemplate = {
  id: "approved-supplier-list",
  section: "supply_chain",
  title: "Approved Supplier List",
  description:
    "Controlled record of who is qualified for what materials, components, or services.",
  documentType: "generic_document",
  documentNoPlaceholder: "e.g. ASL-001",
  complete: true,
  tiptapSections: APPROVED_SUPPLIER_LIST_SECTIONS,
};

const VENDOR_QUALIFICATION: DemoDocumentTemplate = {
  id: "vendor-qualification",
  section: "supply_chain",
  title: "Vendor Qualification",
  description:
    "Qualify a supplier of critical materials, components, or services.",
  documentType: "generic_document",
  documentNoPlaceholder: "e.g. VQ-2026-001",
  outlineMarkdown: `# Vendor Qualification

## 1. Purpose
State why this supplier is being qualified and which material or service is in scope.

## 2. Supplier identity
- Legal name and site address
- Quality contact
- Material / component / service
- Proposed qualification grade

## 3. Quality system
Summarize ISO 13485 / GMP / other certifications and the last audit date.

## 4. Questionnaire
Record Yes / No / N.A. answers for quality system, incoming inspection, change notification, and CAPA.

## 5. Impurities and specifications
List specification limits and how the supplier certifies them.

## 6. Risk and scoring
Overall grade (Excellent / Good / Fair / Poor) and remaining actions before approval.

## 7. Approval
Names, roles, and dates for engineering, quality, and supply chain.
`,
};

const VENDOR_QUALIFICATION_REPORT: DemoDocumentTemplate = {
  id: "vendor-qualification-report",
  section: "supply_chain",
  title: "Vendor Qualification Report",
  description:
    "Documented rationale and evidence for approving a supplier before first purchase.",
  documentType: "generic_document",
  documentNoPlaceholder: "e.g. VQR-2026-001",
  outlineMarkdown: `# Vendor Qualification Report

## 1. Purpose
Document the evaluation evidence and decision to approve (or reject) a supplier before first purchase of the scoped item or service.

## 2. Scope
Supplier, site, material / component / service, specification revision, and proposed ASL status.

## 3. Evaluation inputs
Questionnaire responses, certificates, prior audit reports, sample / first-article results, and risk classification.

## 4. Findings and gaps
Open issues, required CAPAs or SCARs before approval, and any conditional restrictions.

## 5. Decision
Approved / Conditional / Rejected, with the rationale and effective date for purchasing.

## 6. Follow-up
Actions that must complete before unrestricted ASL listing, with owners and due dates.

## 7. Approval
Quality, engineering, and supply-chain signatures.
`,
};

const SUPPLIER_AUDIT_REPORT: DemoDocumentTemplate = {
  id: "supplier-audit-report",
  section: "supply_chain",
  title: "Supplier Audit Report",
  description:
    "Objective evidence from a supplier audit, including findings and CAPA follow-up.",
  documentType: "generic_document",
  documentNoPlaceholder: "e.g. SAR-2026-001",
  outlineMarkdown: `# Supplier Audit Report

## 1. Purpose
Record objective evidence from an on-site or remote supplier audit of a critical (or otherwise scheduled) supplier.

## 2. Audit details
Supplier, site, audit dates, audit type (initial / surveillance / for-cause), lead auditor, and standards / procedures audited against.

## 3. Scope and agenda
Processes, products, and quality-system elements covered; areas deferred and why.

## 4. Observations and findings

| ID | Clause / process | Finding | Severity (Critical / Major / Minor / Observation) | Evidence |
| --- | --- | --- | --- | --- |
|  |  |  |  |  |

## 5. CAPA follow-up
Supplier response due date, acceptance of proposed CAPAs, and verification plan for effectiveness.

## 6. Overall conclusion
Acceptable / Conditionally acceptable / Unacceptable, and impact on ASL status or purchasing holds.

## 7. Distribution and approval
Audit team and quality approval; copy to supply chain and the supplier as applicable.
`,
};

const QUALITY_AGREEMENT: DemoDocumentTemplate = {
  id: "quality-agreement",
  section: "supply_chain",
  title: "Quality Agreement",
  description:
    "Defines responsibilities for change notification, nonconformances, audits, and record access.",
  documentType: "generic_document",
  documentNoPlaceholder: "e.g. QA-2026-001",
  outlineMarkdown: `# Quality Agreement

## 1. Parties and purpose
Name the manufacturer and supplier, and state that this agreement allocates quality responsibilities for the listed products or services.

## 2. Scope of supply
Products, materials, or services covered, including applicable specifications and sites of manufacture.

## 3. Change notification
What changes require prior written notice or approval (process, site, materials, test methods, subcontractors) and the notice period.

## 4. Nonconformances and complaints
How deviations, OOS results, and customer complaints are reported, investigated, and closed; right to reject or return.

## 5. Audits and right of access
Audit rights for the manufacturer (and competent authorities), frequency expectations, and access to relevant quality records.

## 6. Documentation and retention
Certificates of analysis / conformance, batch records access, retention periods, and language of records.

## 7. Term, amendments, and signatures
Effective date, review cycle, amendment process, and authorized signatories for both parties.
`,
};

const PURCHASE_ORDER_PURCHASING_DATA: DemoDocumentTemplate = {
  id: "purchase-order-purchasing-data",
  section: "supply_chain",
  title: "Purchase Order with Purchasing Data",
  description:
    "Where requirements legally reach the supplier — specs, drawings, and revision control.",
  documentType: "generic_document",
  documentNoPlaceholder: "e.g. PO-2026-001",
  outlineMarkdown: `# Purchase Order with Purchasing Data

## 1. Purpose
Capture the purchasing data that must appear on (or be referenced by) the purchase order so quality requirements legally reach the supplier.

## 2. Order identity
PO number, buyer, supplier ASL status, ship-to, need date, and related quality agreement reference.

## 3. Line items and purchasing data

| Line | Part / description | Spec / drawing | Revision | Qty | Inspection / CoC/CoA required | Special instructions |
| --- | --- | --- | --- | --- | --- | --- |
|  |  |  |  |  |  |  |

## 4. Quality requirements
Incoming inspection level, certificate requirements, shelf-life / remaining life, packaging, and labeling.

## 5. Change and revision control
Supplier must manufacture and certify to the listed revision; unauthorized substitutions are not accepted.

## 6. Acceptance
Buyer and quality confirmation that purchasing data is complete before PO release.
`,
};

const INCOMING_INSPECTION_COC_COA: DemoDocumentTemplate = {
  id: "incoming-inspection-coc-coa",
  section: "supply_chain",
  title: "Incoming Inspection with CoC/CoA",
  description:
    "Lot-by-lot evidence that received product meets specification, with CoC/CoA.",
  documentType: "generic_document",
  documentNoPlaceholder: "e.g. IIR-2026-001",
  outlineMarkdown: `# Incoming Inspection Records with CoC/CoA

## 1. Purpose
Document lot-by-lot verification that received material or components meet specification, including review of the supplier Certificate of Conformance / Analysis.

## 2. Receipt identity
PO number, supplier, part number, revision, lot / batch, quantity received, and date received.

## 3. Certificate review
CoC / CoA document number, attributes certified, and whether results meet the purchasing specification.

## 4. Inspection plan and results

| Characteristic | Method | Sample size | Spec limit | Result | Pass / Fail |
| --- | --- | --- | --- | --- | --- |
|  |  |  |  |  |  |

## 5. Disposition
Accept, Conditional accept (with hold notes), or Reject / quarantine — and SCAR / NCR references if failed.

## 6. Sign-off
Inspector and quality review signatures and dates.
`,
};

const SUPPLIER_CORRECTIVE_ACTION_REQUEST: DemoDocumentTemplate = {
  id: "supplier-corrective-action-request",
  section: "supply_chain",
  title: "Supplier Corrective Action Request",
  description:
    "Formal request for a supplier to investigate and correct a quality issue, with effectiveness follow-up.",
  documentType: "generic_document",
  documentNoPlaceholder: "e.g. SCAR-2026-001",
  outlineMarkdown: `# Supplier Corrective Action Request (SCAR)

## 1. Purpose
Request that a supplier investigate a nonconformance or systemic quality issue and implement corrective action with evidence of effectiveness.

## 2. Issue description
What was found, where (incoming inspection, in-process, complaint), affected lots / POs, and severity.

## 3. Containment
Immediate actions required of the supplier (stop ship, sort, recall of WIP) and confirmation due date.

## 4. Root cause
Supplier investigation method and documented root cause; manufacturer review of adequacy.

## 5. Corrective and preventive actions
Actions, owners, target dates, and objective evidence to be submitted.

## 6. Effectiveness check
How and when effectiveness will be verified (e.g. next N lots, re-audit), and SCAR closure criteria.

## 7. Closure
Open / Closed / Escalated (ASL impact), with quality approval.
`,
};

const DEMAND_SUPPLY_FORECAST: DemoDocumentTemplate = {
  id: "demand-supply-forecast",
  section: "supply_chain",
  title: "Demand & Supply Forecasting",
  description:
    "View-only Excel plan: 6-week operating plan for three US and UK sites, plus a 52-week forecast.",
  documentType: "generic_document",
  previewLines: [
    "6-week operating plan",
    "Three manufacturing sites",
    "Open orders and late shipments",
    "52-week strategic forecast",
    "Download the Excel workbook",
  ],
  viewerHref: "/templates/demand-supply-forecast",
};

const USER_REQUIREMENTS: DemoDocumentTemplate = {
  id: "user-requirements",
  section: "design",
  title: "User Requirements",
  description:
    "Capture intended use, user needs, and design inputs from the clinical or customer side.",
  documentType: "generic_document",
  documentNoPlaceholder: "e.g. URS-2026-001",
  complete: true,
  tiptapSections: USER_REQUIREMENTS_SECTIONS,
};

const DESIGN_SPECS: DemoDocumentTemplate = {
  id: "design-specs",
  section: "design",
  title: "Design Specs",
  description:
    "System and component specifications that implement the user requirements.",
  documentType: "generic_document",
  documentNoPlaceholder: "e.g. SPEC-2026-001",
  complete: true,
  tiptapSections: DESIGN_SPECS_SECTIONS,
};

const DFMEA: DemoDocumentTemplate = {
  id: "dfmea",
  section: "design",
  title: "DFMEA",
  description:
    "Design failure mode and effects analysis for the product and its components.",
  documentType: "generic_document",
  documentNoPlaceholder: "e.g. DFMEA-2026-001",
  complete: true,
  tiptapSections: DFMEA_SECTIONS,
};

const DESIGN_TEST_METHODS: DemoDocumentTemplate = {
  id: "design-test-methods",
  section: "design",
  title: "Design Test Methods",
  description:
    "Test methods used to verify that the design meets its specifications.",
  documentType: "generic_document",
  documentNoPlaceholder: "e.g. DTM-2026-001",
  outlineMarkdown: `# Design Test Methods

## 1. Purpose
Which design specifications these methods verify.

## 2. Method index

| Method ID | Title | Specs verified | Sample size | Equipment |
| --- | --- | --- | --- | --- |
|  |  |  |  |  |

## 3. Method details
For each method: principle, apparatus, procedure, data recording, and pass/fail rule.

## 4. Allowed failures
State the percentage of failures allowed, if any, and the statistical rationale.

## 5. References
Standards, work instructions, and related TMV documents.
`,
};

const TEST_METHOD_VALIDATION: DemoDocumentTemplate = {
  id: "test-method-validation",
  section: "design",
  title: "Test Method Validation",
  description:
    "Show that design test methods can be executed reliably and as written.",
  documentType: "generic_document",
  documentNoPlaceholder: "e.g. TMV-2026-001",
  outlineMarkdown: `# Test Method Validation

## 1. Purpose
Can the design test method be executed as written, with acceptable precision and bias?

## 2. Method under validation
Method ID, revision, and the specification it supports.

## 3. Validation protocol
Accuracy, precision, intermediate precision, range, robustness, and sample plan.

## 4. Results
Summarize data against pre-defined acceptance criteria.

## 5. Conclusion
Validated / not validated, with limitations and training notes.
`,
};

const DESIGN_VERIFICATION: DemoDocumentTemplate = {
  id: "design-verification",
  section: "design",
  title: "Design Verification Testing",
  description:
    "Test plan and report showing the product matches design specs, including allowed failures.",
  documentType: "design_verification",
  documentNoPlaceholder: "e.g. DVR-2026-001",
  previewLines: [
    "Purpose & scope",
    "Traceability",
    "Test methods",
    "Results",
    "Conclusion",
  ],
};

const DESIGN_VALIDATION: DemoDocumentTemplate = {
  id: "design-validation",
  section: "design",
  title: "Design Validation",
  description:
    "Validation that the product meets user needs, typically by a group of physicians or intended users.",
  documentType: "generic_document",
  documentNoPlaceholder: "e.g. DVAL-2026-001",
  outlineMarkdown: `# Design Validation

## 1. Purpose
Confirm the product meets user needs in the intended use environment.

## 2. Validators
Physician / user group, specialties, sites, and training provided.

## 3. Protocol
Tasks, success criteria, number of users, and how observations are recorded.

## 4. Results
Task success, use errors, and residual risks.

## 5. Conclusion
Validated for intended use, with any labeling or training follow-ups.
`,
};

const PROCESS_FLOW: DemoDocumentTemplate = {
  id: "process-flow-diagram",
  section: "operations",
  title: "Process Flow Diagram",
  description:
    "Manufacturing process flow from incoming material through finished goods.",
  documentType: "generic_document",
  documentNoPlaceholder: "e.g. PFD-2026-001",
  complete: true,
  tiptapSections: PROCESS_FLOW_DIAGRAM_SECTIONS,
};

const EQ_PLAN: DemoDocumentTemplate = {
  id: "equipment-qualification-plan",
  section: "operations",
  title: "Equipment Qualification Plan",
  description:
    "Plan for IQ / OQ / PQ of manufacturing or laboratory equipment.",
  documentType: "generic_document",
  documentNoPlaceholder: "e.g. EQP-2026-001",
  complete: true,
  tiptapSections: EQUIPMENT_QUALIFICATION_PLAN_SECTIONS,
};

const EQ_REPORT: DemoDocumentTemplate = {
  id: "equipment-qualification-report",
  section: "operations",
  title: "Equipment Qualification Report",
  description:
    "Report of IQ / OQ / PQ execution and the qualified status of the equipment.",
  documentType: "generic_document",
  documentNoPlaceholder: "e.g. EQR-2026-001",
  complete: true,
  tiptapSections: EQUIPMENT_QUALIFICATION_REPORT_SECTIONS,
};

const GOI: DemoDocumentTemplate = {
  id: "graphic-operator-interface",
  section: "operations",
  title: "Graphic Operator Interface",
  description:
    "Manufacturing process instructions and the operator interface on the line.",
  documentType: "generic_document",
  documentNoPlaceholder: "e.g. GOI-2026-001",
  outlineMarkdown: `# Graphic Operator Interface

## 1. Purpose
Process instructions the operator follows at the station, including HMI screens.

## 2. Station and product
Line, station, product family, and revision of this instruction.

## 3. Setup
Materials, tools, and HMI / recipe selection before the run.

## 4. Operating steps
Illustrated or numbered steps, including in-process checks.

## 5. Alarms and recoveries
What the operator does when the interface flags a fault.

## 6. Records
What is signed, scanned, or printed at the end of the batch.
`,
};

const PROCESS_CHAR: DemoDocumentTemplate = {
  id: "process-characterisation",
  section: "operations",
  title: "Process Characterisation",
  description:
    "Edge cases and operating parameters that define the process window.",
  documentType: "generic_document",
  documentNoPlaceholder: "e.g. PC-2026-001",
  outlineMarkdown: `# Process Characterisation

## 1. Purpose
Identify critical process parameters and the proven acceptable range.

## 2. Parameters studied

| Parameter | Range studied | Unit | Effect on CQA | Critical? |
| --- | --- | --- | --- | --- |
|  |  |  |  |  |

## 3. Edge cases
Worst-case combinations that were run and why they bound the window.

## 4. Results
What the data showed for each parameter, including interactions.

## 5. Proposed operating ranges
Set-points and limits to carry into process validation.
`,
};

const OPS_TEST_METHOD: DemoDocumentTemplate = {
  id: "process-test-method",
  section: "operations",
  title: "Test Method",
  description:
    "In-process or release test method used in manufacturing.",
  documentType: "generic_document",
  documentNoPlaceholder: "e.g. TM-2026-001",
  outlineMarkdown: `# Test Method

## 1. Purpose
What this method measures and which specification it supports.

## 2. Materials and equipment
Reagents, instruments, and qualified status.

## 3. Procedure
Sample preparation, measurement, and calculations.

## 4. Acceptance criteria
Numeric limits and how many units may fail.

## 5. Records
Where results are recorded and who reviews them.
`,
};

const TMV_PLAN_REPORT: DemoDocumentTemplate = {
  id: "tmv-plan-report",
  section: "operations",
  title: "TMV Plan & Report",
  description:
    "Test method validation plan and report for a manufacturing test method.",
  documentType: "generic_document",
  documentNoPlaceholder: "e.g. TMV-Mfg-2026-001",
  outlineMarkdown: `# Test Method Validation Plan & Report

## 1. Purpose
Plan and report in one document: can this manufacturing test method be executed as written?

## 2. Method under validation
Method ID, revision, and the in-process or release spec it supports.

## 3. Plan
Characteristics (accuracy, precision, robustness), sample plan, and acceptance criteria.

## 4. Execution and results
Data vs the plan. Note protocol deviations.

## 5. Conclusion
Validated for routine use, with any restrictions on range or operators.
`,
};

const PV_PLAN_REPORT: DemoDocumentTemplate = {
  id: "process-validation-plan-report",
  section: "operations",
  title: "Process Validation Plan & Report",
  description:
    "Process validation protocol and report for the manufacturing process.",
  documentType: "generic_document",
  documentNoPlaceholder: "e.g. PV-2026-001",
  outlineMarkdown: `# Process Validation Plan & Report

## 1. Purpose
Demonstrate that the process consistently produces product meeting specifications.

## 2. Process and product
Product, line, batch size, and the process flow this validation covers.

## 3. Plan
Number of runs, worst-case settings, sampling, and acceptance criteria.

## 4. Results
Run-by-run summary against the plan, including yield and deviations.

## 5. Conclusion
Process is validated / not validated, with the approved operating window.
`,
};

const MASTER_VALIDATION: DemoDocumentTemplate = {
  id: "master-validation-plan-report",
  section: "operations",
  title: "Master Validation Plan & Report",
  description:
    "Site or product-family master validation plan and status report.",
  documentType: "generic_document",
  documentNoPlaceholder: "e.g. MVP-2026-001",
  outlineMarkdown: `# Master Validation Plan & Report

## 1. Purpose
Overall validation strategy for this product family or site.

## 2. Scope
Facilities, utilities, equipment, processes, software, and test methods in scope.

## 3. Approach
IQ / OQ / PQ, process validation, TMV, and cleaning validation — what applies and why.

## 4. Deliverable matrix

| Deliverable | Owner | Status | Document no. |
| --- | --- | --- | --- |
|  |  |  |  |

## 5. Status and gaps
What is complete, what is open, and what blocks release.
`,
};

const DESIGN_TRANSFER: DemoDocumentTemplate = {
  id: "design-transfer",
  section: "operations",
  title: "Design Transfer",
  description:
    "Transfer of the design to manufacturing, including remaining open items.",
  documentType: "generic_document",
  documentNoPlaceholder: "e.g. DT-2026-001",
  outlineMarkdown: `# Design Transfer

## 1. Purpose
Record that design outputs are complete, transferred, and manufacturable.

## 2. Design outputs transferred
Specifications, drawings, BOM, procedures, and inspection methods.

## 3. Manufacturing readiness
Equipment, fixtures, training, and process documentation in place.

## 4. Open items
Gaps that manufacturing or quality still own, with owners and dates.

## 5. Approval
Design, manufacturing, and quality sign-off that transfer is complete.
`,
};

const PFMEA: DemoDocumentTemplate = {
  id: "pfmea",
  section: "operations",
  title: "PFMEA",
  description:
    "Process failure mode and effects analysis for the manufacturing process.",
  documentType: "generic_document",
  documentNoPlaceholder: "e.g. PFMEA-2026-001",
  outlineMarkdown: `# Process FMEA

## 1. Scope
Process steps covered and the product family this analysis applies to.

## 2. Team and method
Participants and the severity / occurrence / detection scales.

## 3. Failure mode analysis

| Process step | Potential failure mode | Potential effects | Sev | Potential causes | Occ | Current controls | Det | RPN | Recommended actions |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
|  |  |  |  |  |  |  |  |  |  |

## 4. High-RPN actions
Actions that must land before process validation.

## 5. Residual risk
Whether remaining process risk is acceptable.
`,
};

const CAPA: DemoDocumentTemplate = {
  id: "capa",
  section: "quality",
  title: "CAPA",
  description:
    "Corrective and preventive action record — investigation, actions, and effectiveness.",
  documentType: "generic_document",
  documentNoPlaceholder: "e.g. CAPA-2026-001",
  complete: true,
  tiptapSections: CAPA_SECTIONS,
};

const DEVIATIONS: DemoDocumentTemplate = {
  id: "deviations",
  section: "quality",
  title: "Deviations",
  description:
    "Deviation investigation report using the DMAIC investigation template.",
  documentType: "investigation_report",
  documentNoPlaceholder: "e.g. DEV/PK/26/001",
  previewLines: ["Define", "Measure", "Analyze", "Improve", "Control"],
};

const CHANGE_CONTROL: DemoDocumentTemplate = {
  id: "change-control",
  section: "quality",
  title: "Change Control",
  description:
    "Evaluate, approve, and implement a change to product, process, or documentation.",
  documentType: "generic_document",
  documentNoPlaceholder: "e.g. CC-2026-001",
  complete: true,
  tiptapSections: CHANGE_CONTROL_SECTIONS,
};

const DOCUMENT_TEMPLATE_TRANSFER: DemoDocumentTemplate = {
  id: "document-template-transfer",
  section: "ma_integration",
  title: "Document & Template Transfer",
  description:
    "Moving SOPs, work instructions, forms and templates into the acquirer's QMS, remapping document numbering, formats and approval workflows. Highest-volume item.",
  documentType: "generic_document",
  documentNoPlaceholder: "e.g. MA-DOC-2026-001",
  complete: true,
  tiptapSections: DOCUMENT_TEMPLATE_TRANSFER_SECTIONS,
};

const DHF_DMR_TRANSFER: DemoDocumentTemplate = {
  id: "dhf-dmr-transfer",
  section: "ma_integration",
  title: "DHF & DMR Transfer",
  description:
    "Design inputs/outputs, V&V, traceability, drawings, specs, BOMs re-indexed into acquirer PLM/QMS.",
  documentType: "generic_document",
  documentNoPlaceholder: "e.g. MA-DHF-2026-001",
  complete: true,
  tiptapSections: DHF_DMR_TRANSFER_SECTIONS,
};

const RISK_FILE_TRANSFER: DemoDocumentTemplate = {
  id: "risk-file-transfer",
  section: "ma_integration",
  title: "Risk File Transfer",
  description:
    "DFMEA/PFMEA/hazard analysis reformatted to acquirer ISO 14971 methodology and scales; re-link to requirements/controls.",
  documentType: "generic_document",
  documentNoPlaceholder: "e.g. MA-RISK-2026-001",
  complete: true,
  tiptapSections: RISK_FILE_TRANSFER_SECTIONS,
};

const ECO_MIGRATION: DemoDocumentTemplate = {
  id: "eco-migration",
  section: "ma_integration",
  title: "ECO Migration",
  description:
    "Open/in-flight ECO/ECN, change history, impact assessments; align change classification rules.",
  documentType: "generic_document",
  documentNoPlaceholder: "e.g. MA-ECO-2026-001",
  outlineMarkdown: `# ECO Migration

## 1. Purpose and cutover date
When open ECO/ECN work stops on the legacy system and continues under the acquirer change process.

## 2. Open / in-flight changes
Legacy ECO/ECN number, title, status, owner, and target implementation date.

## 3. Change history snapshot
Closed changes that must remain searchable for design and regulatory history.

## 4. Classification alignment
Legacy change classes → acquirer classes; impact-assessment fields that must be remapped.

## 5. Impact assessments to carry forward
Quality, regulatory, validation, labeling, inventory, and training impacts still open.

## 6. Migration actions
Which ECOs close before cutover, which reopen as acquirer changes, and owners.

## 7. Close-out
No orphaned open changes; acquirer change control owns all remaining work.
`,
};

const SUPPLIER_VENDOR_TRANSFER: DemoDocumentTemplate = {
  id: "supplier-vendor-transfer",
  section: "ma_integration",
  title: "Supplier & Vendor Transfer",
  description:
    "Re-qualify or grandfather suppliers onto ASL; supplier files, audits, scorecards.",
  documentType: "generic_document",
  documentNoPlaceholder: "e.g. MA-SUP-2026-001",
  outlineMarkdown: `# Supplier & Vendor Transfer

## 1. Purpose and scope
Suppliers of materials, components, or services moving onto the acquirer ASL.

## 2. Supplier inventory
Legal name, site, commodities, criticality, and current approval status.

## 3. Grandfather vs re-qualify
Criteria for accepting existing approvals vs requiring new questionnaires/audits.

## 4. Supplier files to transfer
Quality agreements, certificates, audit reports, scorecards, and change-notification history.

## 5. ASL mapping
Legacy supplier codes → acquirer ASL entries; purchasing and incoming-inspection links.

## 6. Open actions
Pending audits, CAPAs on suppliers, and qualification gaps before go-live.

## 7. Close-out
ASL live; purchasing and quality agree which suppliers are approved to buy from.
`,
};

const QUALITY_AGREEMENT_TRANSFER: DemoDocumentTemplate = {
  id: "quality-agreement-transfer",
  section: "ma_integration",
  title: "Quality Agreement Transfer",
  description:
    "Re-paper supplier quality agreements onto acquirer template (usually one per supplier).",
  documentType: "generic_document",
  documentNoPlaceholder: "e.g. MA-QA-2026-001",
  outlineMarkdown: `# Quality Agreement Transfer

## 1. Purpose
Re-paper supplier quality agreements onto the acquirer template, typically one agreement per supplier.

## 2. Supplier list
Suppliers needing a new or amended quality agreement; priority by criticality and spend.

## 3. Legacy agreement summary
Key obligations, notification windows, audit rights, and complaint/CAPA interfaces.

## 4. Acquirer template gaps
Clauses that differ (change control, records retention, right of access, sub-tier flow-down).

## 5. Negotiation and signing plan
Owners, legal/quality reviewers, and target execution dates.

## 6. Interim controls
How supply continues while agreements are unsigned.

## 7. Close-out
Executed agreements filed; ASL and purchasing references updated.
`,
};

const EQUIPMENT_QUALIFICATION_TRANSFER: DemoDocumentTemplate = {
  id: "equipment-qualification-transfer",
  section: "ma_integration",
  title: "Equipment Qualification",
  description:
    "Equipment inventory, calibration, maintenance, IQ/OQ/PQ protocols/reports, gap assessment vs acquirer validation standards.",
  documentType: "generic_document",
  documentNoPlaceholder: "e.g. MA-EQ-2026-001",
  outlineMarkdown: `# Equipment Qualification Transfer

## 1. Purpose and sites
Equipment at acquired sites that must meet acquirer qualification and metrology standards.

## 2. Equipment inventory
Asset ID, description, location, criticality, and current qualification status.

## 3. Calibration and maintenance
Schedules, providers, last/next due dates, and out-of-tolerance history.

## 4. IQ / OQ / PQ package
Existing protocols and reports; what is complete vs missing.

## 5. Gap assessment
Where legacy validation falls short of acquirer standards; required re-qualification.

## 6. Remediation plan
Tasks, owners, and dates for calibration catch-up and qualification gaps.

## 7. Close-out
Equipment released for use under acquirer controls with current status recorded.
`,
};

const PROCESS_TEST_METHOD_TRANSFER: DemoDocumentTemplate = {
  id: "process-test-method-transfer",
  section: "ma_integration",
  title: "Process & Test Method Transfer",
  description:
    "Process validation, TMV, gauge R&R, software validation for production/test systems.",
  documentType: "generic_document",
  documentNoPlaceholder: "e.g. MA-PTM-2026-001",
  outlineMarkdown: `# Process & Test Method Transfer

## 1. Purpose and scope
Processes and test methods transferring with the product into the acquirer manufacturing/QMS stack.

## 2. Process validation status
PV protocols/reports, acceptance criteria, and remaining open runs.

## 3. Test method validation
TMV packages, gauge R&R results, and methods that need re-validation.

## 4. Production and test software
Systems in scope for software validation; version and configuration baseline.

## 5. Acquirer standard gaps
Where legacy evidence does not meet acquirer PV/TMV/CSV requirements.

## 6. Transfer and remediation plan
Owners, protocols to rewrite, and cutover sequence.

## 7. Close-out
Validated processes and methods released; residual actions tracked.
`,
};

const PART_BOM_MIGRATION: DemoDocumentTemplate = {
  id: "part-bom-migration",
  section: "ma_integration",
  title: "Part & BOM Migration",
  description:
    "Part numbers, revisions, BOM structures, AMLs into ERP/PLM; resolve number conflicts.",
  documentType: "generic_document",
  documentNoPlaceholder: "e.g. MA-BOM-2026-001",
  outlineMarkdown: `# Part & BOM Migration

## 1. Purpose and systems
Legacy ERP/PLM sources and the acquirer targets for parts, revisions, BOMs, and AMLs.

## 2. Part number inventory
Legacy PN, description, revision, UoM, and lifecycle status.

## 3. Conflict resolution
Duplicate or colliding numbers; rename / alias / dual-number rules.

## 4. BOM structures
Multi-level BOMs to migrate; effective dates and alternate BOMs.

## 5. Approved manufacturer lists
AML entries, preferred suppliers, and links to drawings/specs.

## 6. Migration waves
Pilot vs full cutover; data owners and validation checks.

## 7. Close-out
Parts and BOMs live in acquirer ERP/PLM; purchasing and manufacturing confirm readiness.
`,
};

const COMPLAINT_CAPA_MIGRATION: DemoDocumentTemplate = {
  id: "complaint-capa-migration",
  section: "ma_integration",
  title: "Complaint & CAPA Migration",
  description:
    "Open/closed CAPAs, NCRs, complaint history; re-baseline open items for ongoing investigation/regulatory reporting.",
  documentType: "generic_document",
  documentNoPlaceholder: "e.g. MA-CAPA-2026-001",
  outlineMarkdown: `# Complaint & CAPA Migration

## 1. Purpose and regulatory context
Complaint, NCR, and CAPA records that must stay available for investigation and reporting after close.

## 2. Open items
Open CAPAs, NCRs, and complaints with owners, due dates, and current phase.

## 3. Closed history
Volume and retention of closed records needed for trending and regulatory history.

## 4. Re-baseline plan
How open items map into the acquirer system; new numbers, statuses, and investigation owners.

## 5. Reporting interfaces
MDR/vigilance and management-review feeds that must not break during cutover.

## 6. Data migration checks
Completeness, attachment links, and cross-references to product/lot/serial data.

## 7. Close-out
Open items active in the acquirer QMS; closed history searchable; QA confirms reporting continuity.
`,
};

const TOTAL_MATERIAL_ASSESSMENT: DemoDocumentTemplate = {
  id: "total-material-assessment",
  section: "biocompatibility",
  title: "Total Material Assessment",
  description:
    "Design-selection biocompatibility and toxicology assessment across candidate materials (ISO 10993-1:2025, FDA 2023, EU MDR GSPR 10 / PFAS).",
  documentType: "biocompatibility_assessment",
  documentNoPlaceholder: "e.g. BA-2026-001",
  previewLines: [
    "Purpose & device",
    "Contact categorization",
    "Material inventory",
    "Restricted substances / PFAS",
    "Candidate comparison",
  ],
};

const BIOLOGICAL_EVALUATION_PLAN: DemoDocumentTemplate = {
  id: "biological-evaluation-plan",
  section: "biocompatibility",
  title: "Biological Evaluation Plan",
  description:
    "ISO 10993-1 endpoint plan for a device family before generating or waiving biological tests.",
  documentType: "generic_document",
  documentNoPlaceholder: "e.g. BEP-2026-001",
  complete: true,
  tiptapSections: BIOLOGICAL_EVALUATION_PLAN_SECTIONS,
};

const CHEMICAL_CHARACTERIZATION_REPORT: DemoDocumentTemplate = {
  id: "chemical-characterization-report",
  section: "biocompatibility",
  title: "Chemical Characterization Report",
  description:
    "ISO 10993-18 extractables package that feeds toxicological risk assessment and material selection.",
  documentType: "generic_document",
  documentNoPlaceholder: "e.g. CCR-2026-001",
  complete: true,
  tiptapSections: CHEMICAL_CHARACTERIZATION_REPORT_SECTIONS,
};

const TOXICOLOGICAL_RISK_ASSESSMENT: DemoDocumentTemplate = {
  id: "toxicological-risk-assessment",
  section: "biocompatibility",
  title: "Toxicological Risk Assessment",
  description:
    "ISO 10993-17 TRA of extractables/leachables to close biological endpoints without unnecessary animal testing.",
  documentType: "generic_document",
  documentNoPlaceholder: "e.g. TRA-2026-001",
  outlineMarkdown: `# Toxicological Risk Assessment

## 1. Purpose and scope
Device/family, materials, and extractables dataset this TRA evaluates.

## 2. Exposure assumptions
Patient population, contact duration, worst-case dose, and margin of safety basis.

## 3. Compound inventory
Identified extractables/leachables above reporting threshold with estimated daily exposure.

## 4. Hazard identification
Toxicity endpoints, POD/TTC sources, and data gaps per compound.

## 5. Risk characterization
MOS / TTC outcomes and which compounds fail or need further work.

## 6. Unidentified peaks
How UOIs above threshold are bounded and whether additional ID work is required.

## 7. Conclusions and follow-up
Which biological endpoints the TRA supports, and residual testing or design actions.
`,
};

const EXTRACTABLES_LEACHABLES_PROTOCOL: DemoDocumentTemplate = {
  id: "extractables-leachables-protocol",
  section: "biocompatibility",
  title: "Extractables & Leachables Protocol",
  description:
    "Study protocol for controlled extractions and simulated-use leachables aligned to ISO 10993-18.",
  documentType: "generic_document",
  documentNoPlaceholder: "e.g. EL-2026-001",
  outlineMarkdown: `# Extractables & Leachables Protocol

## 1. Purpose and standards
ISO 10993-18 (and related) objectives for this device family.

## 2. Test articles
Parts, lots, manufacturing state, sterilization, and packaging configuration.

## 3. Extraction design
Solvents, temperatures, times, agitation, and extraction ratios.

## 4. Leachables design
Simulated-use vehicle, contact time, and analytical monitoring plan.

## 5. Analytical methods
GC-MS, LC-MS, ICP, and other methods with LOD/LOQ targets.

## 6. Acceptance and reporting
Reporting thresholds, identification confidence rules, and TRA handoff.

## 7. Responsibilities and schedule
Lab, sponsor contacts, sample ship dates, and draft report date.
`,
};

const MATERIAL_EQUIVALENCE_JUSTIFICATION: DemoDocumentTemplate = {
  id: "material-equivalence-justification",
  section: "biocompatibility",
  title: "Material Equivalence Justification",
  description:
    "Justify bridging existing biological or chemical data when a material, supplier, or process changes.",
  documentType: "generic_document",
  documentNoPlaceholder: "e.g. MEJ-2026-001",
  outlineMarkdown: `# Material Equivalence Justification

## 1. Purpose
Which existing data package is being bridged to which new material or process.

## 2. Baseline vs candidate
Composition, supplier, manufacturing, and contact role comparison.

## 3. Differences that matter
Colorants, additives, sterilization, surface area, and processing deltas.

## 4. Data to bridge
Prior chemical characterization, TRA, and biological tests claimed as applicable.

## 5. Residual gaps
New extractables work, TRA updates, or biological tests still required.

## 6. Conclusion
Accept bridge, accept with conditions, or reject and generate new evidence.
`,
};

const RESTRICTED_SUBSTANCE_PFAS_SCREEN: DemoDocumentTemplate = {
  id: "restricted-substance-pfas-screen",
  section: "biocompatibility",
  title: "Restricted Substance & PFAS Screen",
  description:
    "Screen materials for PFAS, CMR/ED, REACH, RoHS, and other market-access restricted substances before design lock.",
  documentType: "generic_document",
  documentNoPlaceholder: "e.g. RSS-2026-001",
  outlineMarkdown: `# Restricted Substance & PFAS Screen

## 1. Purpose and markets
US, EU MDR, and other regions whose substance rules apply to this design.

## 2. Bill of materials in scope
Patient-contacting and fluid-path materials/components screened.

## 3. Restricted-substance findings
PFAS, CMR/ED, REACH SVHC, RoHS, latex, phthalates, and other flags.

## 4. Supplier declarations
CoC / composition declarations received vs still outstanding.

## 5. Design implications
Materials eliminated, derogation runway, or alternative path required.

## 6. Follow-up actions
Owners and dates for missing declarations, substitutions, or RA review.
`,
};

const BIOLOGICAL_TESTING_SUMMARY: DemoDocumentTemplate = {
  id: "biological-testing-summary",
  section: "biocompatibility",
  title: "Biological Testing Summary",
  description:
    "Consolidate completed ISO 10993 biological tests, waivers, and remaining gaps for a device family.",
  documentType: "generic_document",
  documentNoPlaceholder: "e.g. BTS-2026-001",
  outlineMarkdown: `# Biological Testing Summary

## 1. Purpose and device
Device/family, contact category, and BEP revision this summary tracks.

## 2. Completed tests
Endpoint, standard, lab, report number, result, and date.

## 3. Waivers and TRA-supported endpoints
Endpoints closed without new animal or in vitro tests, with rationale.

## 4. Open gaps
Endpoints still required, planned studies, and blocking design decisions.

## 5. Failures and investigations
Any failed or inconclusive results and CAPA / redesign links.

## 6. Conclusion
Ready for design freeze / submission vs remaining work.
`,
};

const BIOCOMPATIBILITY_CHANGE_IMPACT: DemoDocumentTemplate = {
  id: "biocompatibility-change-impact",
  section: "biocompatibility",
  title: "Biocompatibility Change Impact",
  description:
    "Assess whether a material, supplier, process, or sterilization change reopens biological evaluation.",
  documentType: "generic_document",
  documentNoPlaceholder: "e.g. BCI-2026-001",
  outlineMarkdown: `# Biocompatibility Change Impact

## 1. Change description
What changed (material, supplier, process, sterilization, packaging) and why.

## 2. Affected contact materials
Components and contact groups touched by the change.

## 3. Prior evaluation status
Existing BEP, chemical characterization, TRA, and biological tests on file.

## 4. Impact analysis
Whether composition, extractables, or contact conditions meaningfully change.

## 5. Required actions
No action, update screen only, new chemistry/TRA, or new biological tests.

## 6. Decision and approvals
RA / biocompatibility conclusion and link to ECO/change control.
`,
};

const MATERIAL_COMPOSITION_DECLARATION: DemoDocumentTemplate = {
  id: "material-composition-declaration",
  section: "biocompatibility",
  title: "Material Composition Declaration",
  description:
    "Supplier or internal declaration of formulation, additives, colorants, and master-file references for a contacting material.",
  documentType: "generic_document",
  documentNoPlaceholder: "e.g. MCD-2026-001",
  outlineMarkdown: `# Material Composition Declaration

## 1. Material identity
Trade name, grade, CAS where applicable, supplier, and manufacturing site.

## 2. Intended use on device
Component(s), contact group, and sterilization method.

## 3. Formulation disclosure
Base polymer/metal/ceramic, additives, colorants, processing aids, and % w/w if known.

## 4. Restricted substances
PFAS, CMR/ED, REACH SVHC, RoHS, latex, phthalates — present / absent / unknown.

## 5. Supporting files
Master file / DMF / LoA, CoC, SDS, and prior biocompatibility letters.

## 6. Declaration and signature
Supplier or internal owner attestation and date.
`,
};

export const BLANK_DOCUMENT_TEMPLATE: DemoDocumentTemplate = {
  id: "blank-document",
  section: "design",
  title: "Blank document",
  description: "Start from an empty page with no outline.",
  documentType: "generic_document",
  documentNoPlaceholder: "e.g. DOC-2026-001",
  listed: false,
};

export const DEMO_DOCUMENT_TEMPLATES: readonly DemoDocumentTemplate[] = [
  SUPPLIER_CONTROL_PROCEDURE,
  SUPPLIER_RISK_CLASSIFICATION,
  APPROVED_SUPPLIER_LIST,
  VENDOR_QUALIFICATION,
  VENDOR_QUALIFICATION_REPORT,
  SUPPLIER_AUDIT_REPORT,
  QUALITY_AGREEMENT,
  PURCHASE_ORDER_PURCHASING_DATA,
  INCOMING_INSPECTION_COC_COA,
  SUPPLIER_CORRECTIVE_ACTION_REQUEST,
  DEMAND_SUPPLY_FORECAST,
  USER_REQUIREMENTS,
  DESIGN_SPECS,
  DFMEA,
  DESIGN_TEST_METHODS,
  TEST_METHOD_VALIDATION,
  DESIGN_VERIFICATION,
  DESIGN_VALIDATION,
  PROCESS_FLOW,
  EQ_PLAN,
  EQ_REPORT,
  GOI,
  PROCESS_CHAR,
  OPS_TEST_METHOD,
  TMV_PLAN_REPORT,
  PV_PLAN_REPORT,
  MASTER_VALIDATION,
  DESIGN_TRANSFER,
  PFMEA,
  CAPA,
  DEVIATIONS,
  CHANGE_CONTROL,
  DOCUMENT_TEMPLATE_TRANSFER,
  DHF_DMR_TRANSFER,
  RISK_FILE_TRANSFER,
  ECO_MIGRATION,
  SUPPLIER_VENDOR_TRANSFER,
  QUALITY_AGREEMENT_TRANSFER,
  EQUIPMENT_QUALIFICATION_TRANSFER,
  PROCESS_TEST_METHOD_TRANSFER,
  PART_BOM_MIGRATION,
  COMPLAINT_CAPA_MIGRATION,
  TOTAL_MATERIAL_ASSESSMENT,
  BIOLOGICAL_EVALUATION_PLAN,
  CHEMICAL_CHARACTERIZATION_REPORT,
  TOXICOLOGICAL_RISK_ASSESSMENT,
  EXTRACTABLES_LEACHABLES_PROTOCOL,
  MATERIAL_EQUIVALENCE_JUSTIFICATION,
  RESTRICTED_SUBSTANCE_PFAS_SCREEN,
  BIOLOGICAL_TESTING_SUMMARY,
  BIOCOMPATIBILITY_CHANGE_IMPACT,
  MATERIAL_COMPOSITION_DECLARATION,
  BLANK_DOCUMENT_TEMPLATE,
];

const TEMPLATE_BY_ID = new Map(
  DEMO_DOCUMENT_TEMPLATES.map((template) => [template.id, template])
);

export function demoTemplateById(
  id: string
): DemoDocumentTemplate | undefined {
  return TEMPLATE_BY_ID.get(id);
}

export function listedDemoTemplates(): DemoDocumentTemplate[] {
  return DEMO_DOCUMENT_TEMPLATES.filter((template) => template.listed !== false);
}

export function listedDemoTemplatesInSection(
  section: DemoTemplateSectionId
): DemoDocumentTemplate[] {
  return listedDemoTemplates().filter((template) => template.section === section);
}

/**
 * True when a gallery template is complete and exports cleanly to Word as this
 * form: either a dedicated structured document type (Deviations, Design
 * Verification) or a full TipTap template marked `complete: true`.
 */
export function isDemoTemplateExportReady(
  template: Pick<DemoDocumentTemplate, "documentType" | "complete">
): boolean {
  return template.documentType !== "generic_document" || template.complete === true;
}

export type DemoTemplateMetadata = {
  demoTemplateId: string;
  demoTemplateTitle: string;
  demoTemplateSection: DemoTemplateSectionId;
};

export function demoTemplateMetadata(
  template: DemoDocumentTemplate
): DemoTemplateMetadata {
  return {
    demoTemplateId: template.id,
    demoTemplateTitle: template.title,
    demoTemplateSection: template.section,
  };
}

export function demoTemplateTitleFromMetadata(
  metadata: Record<string, unknown> | null | undefined
): string | null {
  if (!metadata || typeof metadata !== "object") return null;
  const title = metadata.demoTemplateTitle;
  return typeof title === "string" && title.trim() ? title.trim() : null;
}
