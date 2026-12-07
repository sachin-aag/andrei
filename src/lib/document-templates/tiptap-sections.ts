import type { JSONContent } from "@tiptap/core";

/** Leaf empty doc — do not import `@/lib/tiptap/rich-text` (it pulls markdown → RICH_FIELD_PATHS). */
function emptyDoc(): JSONContent {
  return {
    type: "doc",
    content: [{ type: "paragraph" }],
  };
}

function headerRow(headers: readonly string[]): JSONContent {
  return {
    type: "tableRow",
    content: headers.map((text) => ({
      type: "tableHeader",
      attrs: { colspan: 1, rowspan: 1, colwidth: null },
      content: [
        {
          type: "paragraph",
          content: [{ type: "text", text }],
        },
      ],
    })),
  };
}

function emptyDataRow(columnCount: number): JSONContent {
  return {
    type: "tableRow",
    content: Array.from({ length: columnCount }, () => ({
      type: "tableCell",
      attrs: { colspan: 1, rowspan: 1, colwidth: null },
      content: [{ type: "paragraph" }],
    })),
  };
}

function seededTableDoc(headers: readonly string[]): JSONContent {
  return {
    type: "doc",
    content: [
      {
        type: "table",
        content: [headerRow(headers), emptyDataRow(headers.length)],
      },
    ],
  };
}

/**
 * One titled TipTap box — MJ investigation-report style. Complete demo
 * gallery templates seed these instead of a Word-like markdown body.
 */
export type DemoTiptapSection = {
  key: string;
  label: string;
  description: string;
  placeholder: string;
  /** When set, the empty field is a header row plus one blank data row. */
  tableHeaders?: readonly string[];
};

const APPROVALS = ["Role", "Name", "Title", "Approval", "Date"] as const;
const DOC_CONTROL = ["Field", "Value"] as const;

function sec(
  key: string,
  label: string,
  description: string,
  placeholder: string,
  tableHeaders?: readonly string[]
): DemoTiptapSection {
  return tableHeaders
    ? { key, label, description, placeholder, tableHeaders }
    : { key, label, description, placeholder };
}

function narrativeWithTable(headers: readonly string[]): JSONContent {
  return {
    type: "doc",
    content: [
      { type: "paragraph" },
      ...(seededTableDoc(headers).content ?? []),
    ],
  };
}

export function emptyDemoTiptapContent(section: DemoTiptapSection): {
  narrative: JSONContent;
} {
  if (section.tableHeaders && section.tableHeaders.length > 0) {
    return { narrative: narrativeWithTable(section.tableHeaders) };
  }
  return { narrative: emptyDoc() };
}

export const SUPPLIER_CONTROL_PROCEDURE_SECTIONS: readonly DemoTiptapSection[] = [
  sec(
    "scp_purpose",
    "Purpose",
    "Why this procedure exists and which supplier-control outcomes it governs.",
    "State the purpose of supplier control and the quality outcomes it is meant to protect."
  ),
  sec(
    "scp_scope",
    "Scope",
    "Materials, services, and sites this procedure covers — and what it excludes.",
    "Name the materials, components, services, and sites in scope. Note any exclusions."
  ),
  sec(
    "scp_roles",
    "Roles & responsibilities",
    "Who owns qualification, monitoring, incoming inspection, and disqualification.",
    "Assign owners for qualification, risk classification, incoming inspection, and ASL maintenance."
  ),
  sec(
    "scp_lifecycle",
    "Supplier lifecycle",
    "How a supplier is introduced, qualified, monitored, and removed.",
    "Describe the path from candidate to approved, then ongoing monitoring and exit."
  ),
  sec(
    "scp_control_matrix",
    "Control matrix",
    "Controls that apply by supplier risk class (audit, inspection, agreement, CoC).",
    "Map each risk class to the required controls. Add rows as needed.",
    ["Risk class", "Audit", "Incoming inspection", "Quality agreement", "CoC / CoA"]
  ),
  sec(
    "scp_records",
    "Records",
    "Which records this procedure creates and where they are retained.",
    "List the records (ASL, risk file, audit reports) and retention location."
  ),
  sec(
    "scp_approvals",
    "Approvals",
    "Who authors, reviews, and approves this procedure.",
    "Record author, reviewer, and approver. Leave unused rows blank.",
    APPROVALS
  ),
];

export const SUPPLIER_RISK_CLASSIFICATION_SECTIONS: readonly DemoTiptapSection[] = [
  sec(
    "src_purpose",
    "Purpose",
    "Why suppliers are classified and how class drives control intensity.",
    "State why risk class is assigned and which downstream controls it drives."
  ),
  sec(
    "src_scoring",
    "Scoring method",
    "Factors and scale used to classify a supplier.",
    "Describe the factors (criticality, process capability, quality history) and the rating scale."
  ),
  sec(
    "src_matrix",
    "Classification matrix",
    "Scored suppliers with resulting class and rationale.",
    "Add one row per supplier. Leave cells blank until scored.",
    [
      "Supplier",
      "Material / service",
      "Criticality",
      "Quality history",
      "Class",
      "Rationale",
    ]
  ),
  sec(
    "src_control_plan",
    "Control plan by class",
    "Audit frequency, inspection level, and agreement requirements per class.",
    "State the default controls for each class (critical, major, minor).",
    ["Class", "Audit frequency", "Inspection level", "Quality agreement", "Notes"]
  ),
  sec(
    "src_triggers",
    "Reclassification triggers",
    "Events that force a class review (SCAR, audit finding, process change).",
    "List the events that reopen classification and who owns the review."
  ),
  sec(
    "src_approvals",
    "Approvals",
    "Who authors, reviews, and approves this classification.",
    "Record author, reviewer, and approver.",
    APPROVALS
  ),
];

export const APPROVED_SUPPLIER_LIST_SECTIONS: readonly DemoTiptapSection[] = [
  sec(
    "asl_purpose",
    "Purpose",
    "What the ASL authorizes and who may use it for purchasing.",
    "State that purchasing may only order from listed, current-status suppliers."
  ),
  sec(
    "asl_register",
    "Approved suppliers",
    "The controlled list of qualified suppliers and approved scope.",
    "Add one row per approved supplier. Status must match the current qualification.",
    [
      "Supplier",
      "Site",
      "Approved scope",
      "Risk class",
      "Status",
      "Next review",
      "Owner",
    ]
  ),
  sec(
    "asl_holds",
    "Holds & restrictions",
    "Suppliers on hold, limited use, or pending requalification.",
    "Record any hold, restriction, or pending action. Leave blank if none.",
    ["Supplier", "Restriction", "Reason", "Opened", "Owner", "Status"]
  ),
  sec(
    "asl_change_log",
    "Change log",
    "Additions, removals, and scope changes since the last issue.",
    "Log each ASL change with date and reason.",
    ["Date", "Supplier", "Change", "Reason", "Author"]
  ),
  sec(
    "asl_review",
    "Periodic review",
    "How often the list is reviewed and what evidence is checked.",
    "State the review cycle and the evidence (audits, SCARs, incoming data) that is checked."
  ),
  sec(
    "asl_approvals",
    "Approvals",
    "Who authors, reviews, and approves this issue of the ASL.",
    "Record author, reviewer, and approver.",
    APPROVALS
  ),
];

export const USER_REQUIREMENTS_SECTIONS: readonly DemoTiptapSection[] = [
  sec(
    "urs_purpose",
    "Purpose",
    "What this URS captures and which product or system it belongs to.",
    "Name the product or system and the design phase this URS covers."
  ),
  sec(
    "urs_environment",
    "Use environment",
    "Operating, storage, and infrastructure conditions the design must assume.",
    "Describe intended use setting, environment, utilities, and service life.",
    ["Condition", "Requirement / range", "Reference"]
  ),
  sec(
    "urs_needs",
    "User needs",
    "Traceable user-need statements with priority and validation basis.",
    "Add one row per user need. Keep statements testable.",
    ["Need ID", "Category", "User need", "Priority", "Validation basis", "Spec trace"]
  ),
  sec(
    "urs_safety",
    "Safety & usability",
    "Alarms, safe states, human factors, and reprocessing needs.",
    "Capture safety, alarm, usability, and reprocessing needs that must survive into specs."
  ),
  sec(
    "urs_regulatory",
    "Applicable standards",
    "Regulations and standards this design must satisfy.",
    "List each applicable standard and the deliverable it drives.",
    ["Standard / regulation", "Applicability", "Key deliverable"]
  ),
  sec(
    "urs_approvals",
    "Approvals",
    "Who authors, reviews, and approves this URS.",
    "Record author, clinical, R&D, and QA reviewers.",
    APPROVALS
  ),
];

export const DESIGN_SPECS_SECTIONS: readonly DemoTiptapSection[] = [
  sec(
    "dspec_purpose",
    "Purpose",
    "Which product or subsystem this specification baselines.",
    "Name the product or subsystem, parent URS, and design phase."
  ),
  sec(
    "dspec_system",
    "System specifications",
    "Measurable design outputs with tolerance, verification, and URS trace.",
    "Add one row per specification. Keep units and limits explicit.",
    [
      "Spec ID",
      "Parameter",
      "Nominal / target",
      "Tolerance / limit",
      "Verification method",
      "URS / risk trace",
    ]
  ),
  sec(
    "dspec_component",
    "Components & materials",
    "Drawings, part numbers, materials, and CTQ attributes.",
    "List each component or assembly with drawing, material, and CTQ attributes.",
    [
      "Comp ID",
      "Component / assembly",
      "Drawing / part no.",
      "Rev",
      "Material / standard",
      "CTQ attributes",
    ]
  ),
  sec(
    "dspec_interface",
    "Interfaces",
    "Mechanical, electrical, fluidic, and software interfaces.",
    "Describe each interface, connected elements, and verification method.",
    [
      "Interface ID",
      "Type",
      "Connected elements",
      "Specification & tolerance",
      "Verification method",
    ]
  ),
  sec(
    "dspec_rtm",
    "Traceability",
    "URS to spec to risk control to verification.",
    "Trace each URS ID through spec, risk control, and verification status.",
    [
      "URS ID",
      "Design spec ID",
      "Risk control ID",
      "Verification method",
      "DV protocol / report",
      "Status",
    ]
  ),
  sec(
    "dspec_approvals",
    "Approvals",
    "Who authors, reviews, and approves this specification.",
    "Record author, systems lead, manufacturing, and QA.",
    APPROVALS
  ),
];

export const DFMEA_SECTIONS: readonly DemoTiptapSection[] = [
  sec(
    "dfmea_purpose",
    "Purpose & scope",
    "Product or assembly, design revision, and governing risk plan.",
    "Name the product or assembly, design revision, and the risk-management plan this DFMEA supports."
  ),
  sec(
    "dfmea_team",
    "Team",
    "Cross-functional participants and their contribution.",
    "List facilitators and reviewers by discipline.",
    ["Name", "Function / discipline", "Contribution"]
  ),
  sec(
    "dfmea_scales",
    "Severity, occurrence, detectability",
    "Rating scales used in this DFMEA.",
    "State the S/O/D scales, or confirm the site standard is used without change.",
    ["Rating", "Severity (S)", "Occurrence (O)", "Detectability (D)"]
  ),
  sec(
    "dfmea_worksheet",
    "DFMEA worksheet",
    "Failure modes, effects, causes, controls, RPN, and risk controls.",
    "Add one row per failure mode. Leave ratings blank until scored.",
    [
      "ID",
      "Item / function",
      "Failure mode",
      "Effect",
      "S",
      "Cause",
      "O",
      "Current controls",
      "D",
      "RPN",
      "Risk control",
      "Post RPN",
    ]
  ),
  sec(
    "dfmea_actions",
    "Risk-control actions",
    "Actions that reduce residual risk, with owner and due date.",
    "Track each risk-control action to a DFMEA row.",
    [
      "Action ID",
      "DFMEA ID",
      "Risk control",
      "Spec / IFU trace",
      "Verification ref",
      "Owner",
      "Target date",
      "Status",
    ]
  ),
  sec(
    "dfmea_approvals",
    "Approvals",
    "Who facilitates, reviews, and approves this DFMEA.",
    "Record facilitator, R&D, clinical/risk, and QA.",
    APPROVALS
  ),
];

export const PROCESS_FLOW_DIAGRAM_SECTIONS: readonly DemoTiptapSection[] = [
  sec(
    "pfd_purpose",
    "Purpose",
    "Which process this diagram describes and the product it makes.",
    "Name the process, product family, and the manufacturing site."
  ),
  sec(
    "pfd_sequence",
    "Process sequence",
    "Narrative of the flow from incoming to finished goods.",
    "Describe the process in order. Note hold points, inspections, and rework loops."
  ),
  sec(
    "pfd_steps",
    "Process steps",
    "Numbered operations with equipment, parameters, and outputs.",
    "Add one row per step. Keep parameters and outputs specific.",
    [
      "Step",
      "Operation",
      "Equipment",
      "Key parameters",
      "Output",
      "In-process check",
    ]
  ),
  sec(
    "pfd_materials",
    "Materials & utilities",
    "Inputs, intermediates, and utilities consumed by the process.",
    "List materials, components, and utilities against the steps that use them.",
    ["Item", "Type", "Used at step", "Specification / grade", "Notes"]
  ),
  sec(
    "pfd_critical",
    "Critical steps & controls",
    "Steps that affect product quality and the controls at those steps.",
    "Identify CQAs/CPPs and the in-process controls that protect them."
  ),
  sec(
    "pfd_approvals",
    "Approvals",
    "Who authors, reviews, and approves this process flow.",
    "Record process owner, manufacturing, and QA.",
    APPROVALS
  ),
];

export const EQUIPMENT_QUALIFICATION_PLAN_SECTIONS: readonly DemoTiptapSection[] = [
  sec(
    "eqp_purpose",
    "Purpose",
    "Which equipment this plan qualifies and why qualification is required.",
    "Name the equipment, system ID, and the intended use that requires qualification."
  ),
  sec(
    "eqp_roles",
    "Roles",
    "Who executes, reviews, and approves IQ/OQ/PQ.",
    "Assign execution, review, and approval owners for each qualification stage.",
    ["Role", "Name", "Responsibility"]
  ),
  sec(
    "eqp_prerequisites",
    "Prerequisites",
    "URS, vendor docs, utilities, and training that must be in place first.",
    "List documents, utilities, and training that must be complete before IQ starts."
  ),
  sec(
    "eqp_strategy",
    "Qualification strategy",
    "IQ, OQ, and PQ scope, methods, and acceptance criteria.",
    "Summarize what each stage will demonstrate and the acceptance criteria.",
    ["Stage", "Scope", "Method", "Acceptance criteria", "Deliverable"]
  ),
  sec(
    "eqp_deviations",
    "Deviation handling",
    "How qualification deviations are recorded and closed.",
    "State how deviations, discrepancies, and change during qualification are handled."
  ),
  sec(
    "eqp_approvals",
    "Approvals",
    "Who authors, reviews, and approves this plan.",
    "Record author, engineering, and QA.",
    APPROVALS
  ),
];

export const EQUIPMENT_QUALIFICATION_REPORT_SECTIONS: readonly DemoTiptapSection[] = [
  sec(
    "eqr_summary",
    "Executive summary",
    "Whether the equipment met the plan and is released for use.",
    "State the qualification outcome in one paragraph: pass, pass with deviations, or fail."
  ),
  sec(
    "eqr_identity",
    "Equipment identity",
    "Make, model, serial, location, and software version.",
    "Identify the equipment as qualified, including location and software/firmware.",
    DOC_CONTROL
  ),
  sec(
    "eqr_execution",
    "Execution summary",
    "When IQ/OQ/PQ ran, who executed, and which protocol revisions were used.",
    "Record dates, executors, protocol numbers, and revisions for each stage.",
    ["Stage", "Protocol / rev", "Executed by", "Dates", "Result"]
  ),
  sec(
    "eqr_results",
    "Results",
    "Acceptance criteria versus observed results.",
    "Summarize results against the plan. Attach detailed data in Documents.",
    ["Test / check", "Acceptance criteria", "Result", "Pass / fail", "Comment"]
  ),
  sec(
    "eqr_deviations",
    "Deviations",
    "Qualification deviations, impact, and closure.",
    "List each deviation or write that none occurred.",
    ["ID", "Description", "Impact", "Disposition", "Closed"]
  ),
  sec(
    "eqr_conclusion",
    "Conclusion & handover",
    "Release statement and remaining actions before routine use.",
    "State whether the equipment is released, any restrictions, and remaining actions."
  ),
  sec(
    "eqr_approvals",
    "Approvals",
    "Who authors, reviews, and approves this report.",
    "Record author, engineering, and QA.",
    APPROVALS
  ),
];

export const CAPA_SECTIONS: readonly DemoTiptapSection[] = [
  sec(
    "capa_problem",
    "Problem description",
    "What happened, where, when, and what product or process was affected.",
    "State the nonconformance or trend in facts — what, where, when, and affected lots or processes. Do not conclude root cause here."
  ),
  sec(
    "capa_containment",
    "Immediate containment",
    "Actions taken to protect product, process, and the customer while investigation runs.",
    "Describe containment, quarantines, customer communication, and the initial risk screen."
  ),
  sec(
    "capa_root_cause",
    "Root cause",
    "Investigation method and the cause that the actions will address.",
    "Name the investigation method and the root cause. Separate contributing factors from the cause that CAPA will fix."
  ),
  sec(
    "capa_actions",
    "Corrective & preventive actions",
    "Actions, owners, and due dates that address the cause and prevent recurrence.",
    "List each action as corrective or preventive, with owner and due date.",
    ["Action ID", "Type", "Action", "Owner", "Due date", "Status"]
  ),
  sec(
    "capa_implementation",
    "Implementation",
    "Evidence that actions were completed as written.",
    "Record what was implemented, when, and where the evidence lives."
  ),
  sec(
    "capa_effectiveness",
    "Effectiveness check",
    "How success will be measured and whether the check passed.",
    "State the effectiveness method, period, acceptance criteria, and result."
  ),
  sec(
    "capa_closure",
    "Closure",
    "Final risk statement and approval to close.",
    "Confirm residual risk is acceptable and name who authorizes closure.",
    APPROVALS
  ),
];

export const CHANGE_CONTROL_SECTIONS: readonly DemoTiptapSection[] = [
  sec(
    "chg_summary",
    "Change summary",
    "What is changing, why, and which product, process, or document is affected.",
    "Describe the proposed change, the reason, and the items in scope."
  ),
  sec(
    "chg_impact",
    "Impact assessment",
    "Quality, regulatory, validation, training, and supply impact.",
    "Assess impact on product quality, regulatory filings, validation, training, and supply.",
    ["Area", "Impact (Y/N)", "Assessment", "Actions required"]
  ),
  sec(
    "chg_classification",
    "Classification",
    "Major / minor (or site equivalent) and the justification.",
    "Classify the change and justify the class against the site SOP."
  ),
  sec(
    "chg_implementation",
    "Implementation plan",
    "Tasks, owners, and the sequence needed to put the change live.",
    "List implementation tasks with owners and due dates.",
    ["Task", "Owner", "Due date", "Status", "Evidence"]
  ),
  sec(
    "chg_verification",
    "Verification",
    "How the implemented change will be shown to have worked.",
    "State verification or validation activities and the acceptance criteria."
  ),
  sec(
    "chg_approvals",
    "Approvals",
    "Who reviews and approves the change before implementation.",
    "Record requester, functional reviewers, and QA.",
    APPROVALS
  ),
];

export const DOCUMENT_TEMPLATE_TRANSFER_SECTIONS: readonly DemoTiptapSection[] = [
  sec(
    "dtt_purpose",
    "Purpose",
    "Which QMS documents move into the acquirer system and by when.",
    "Name the acquired site, the target QMS, and the cutover date."
  ),
  sec(
    "dtt_governance",
    "Governance",
    "Acquirer and acquired-site owners for the transfer.",
    "Assign QA, document control, RA, operations, and training owners on both sides.",
    ["Role", "Acquirer", "Acquired site", "Responsibilities"]
  ),
  sec(
    "dtt_inventory",
    "Document inventory",
    "Legacy documents, disposition, and target numbers.",
    "Add one row per legacy document. Disposition is migrate, retire, or merge.",
    [
      "Legacy doc no.",
      "Title & rev",
      "Type",
      "Disposition",
      "Target doc no.",
      "Owner",
      "Wave",
      "Status",
    ]
  ),
  sec(
    "dtt_remapping",
    "Numbering & templates",
    "How legacy numbers, templates, and approval routes convert.",
    "Record numbering, template, routing, and review-cycle conversion rules.",
    ["Element", "Legacy convention", "Target convention", "Conversion rule"]
  ),
  sec(
    "dtt_waves",
    "Transfer waves",
    "Batches of documents with draft, approval, training, and go-live dates.",
    "Plan each wave with dates. Wave 1 should be the critical QMS set.",
    [
      "Wave",
      "Document scope",
      "Draft complete",
      "QA approval",
      "Training window",
      "Go-live",
    ]
  ),
  sec(
    "dtt_gaps",
    "Gaps",
    "Unmapped SOPs, policy conflicts, and interim controls.",
    "List gaps that block cutover and the interim control until they close.",
    ["Gap ID", "Discrepancy", "Impact", "Interim control", "Owner", "Target date"]
  ),
  sec(
    "dtt_closeout",
    "Close-out",
    "Evidence that migrated documents are effective in the acquirer QMS.",
    "State remaining actions and who authorizes QMS cutover.",
    APPROVALS
  ),
];

export const DHF_DMR_TRANSFER_SECTIONS: readonly DemoTiptapSection[] = [
  sec(
    "dhf_purpose",
    "Purpose",
    "Which design files and DMR records move, and into which PLM/QMS.",
    "Name the acquired entity, product families, and the target PLM or QMS."
  ),
  sec(
    "dhf_inventory",
    "DHF inventory",
    "Design inputs, outputs, V&V, and risk files to transfer.",
    "List DHF elements with legacy location and target location.",
    [
      "DHF element",
      "Legacy location / ID",
      "Rev",
      "Target location / ID",
      "Owner",
      "Status",
    ]
  ),
  sec(
    "dhf_dmr",
    "DMR inventory",
    "Drawings, specs, BOMs, and manufacturing records.",
    "List DMR records with disposition and target identifiers.",
    [
      "DMR record",
      "Legacy ID / rev",
      "Disposition",
      "Target ID / rev",
      "Owner",
      "Status",
    ]
  ),
  sec(
    "dhf_indexing",
    "Indexing & traceability",
    "How files are re-indexed so URS/spec/V&V links survive.",
    "Describe the re-index scheme and how traceability links are rebuilt."
  ),
  sec(
    "dhf_findings",
    "Completeness findings",
    "Missing files, broken links, and required remediation.",
    "Record gaps found during inventory. Leave blank if the file is complete.",
    ["Finding ID", "Gap", "Impact", "Remediation", "Owner", "Status"]
  ),
  sec(
    "dhf_closeout",
    "Close-out",
    "Handover of DHF/DMR ownership to the acquirer.",
    "State remaining actions and who accepts ownership.",
    APPROVALS
  ),
];

export const RISK_FILE_TRANSFER_SECTIONS: readonly DemoTiptapSection[] = [
  sec(
    "rft_purpose",
    "Purpose",
    "Which risk files are reformatted to the acquirer ISO 14971 method.",
    "Name the products, legacy risk files, and the target risk methodology."
  ),
  sec(
    "rft_inventory",
    "Risk-file inventory",
    "DFMEA, PFMEA, and hazard analyses in scope.",
    "List each risk file, revision, and disposition.",
    ["File", "Type", "Legacy ID / rev", "Disposition", "Target ID", "Owner", "Status"]
  ),
  sec(
    "rft_crosswalk",
    "Scale crosswalk",
    "How legacy S/O/D or probability/severity maps onto acquirer scales.",
    "Map legacy ratings onto the acquirer scales so residual risk is not silently changed.",
    ["Legacy rating", "Meaning", "Acquirer rating", "Conversion rule"]
  ),
  sec(
    "rft_relink",
    "Requirement & control re-link",
    "How hazards re-link to URS, specs, and risk controls after transfer.",
    "Describe how each hazard is re-linked to requirements and implemented controls."
  ),
  sec(
    "rft_gaps",
    "Gaps",
    "Hazards, benefits, or residual-risk justifications that do not convert cleanly.",
    "List conversion gaps and the mitigation until the acquirer file is approved.",
    ["Gap ID", "Issue", "Impact", "Mitigation", "Owner", "Target date"]
  ),
  sec(
    "rft_closeout",
    "Close-out",
    "Acceptance of the transferred risk file as the living ISO 14971 record.",
    "State remaining actions and who accepts the transferred file.",
    APPROVALS
  ),
];

export const BIOLOGICAL_EVALUATION_PLAN_SECTIONS: readonly DemoTiptapSection[] = [
  sec(
    "bep_purpose",
    "Purpose and scope",
    "Device family, lifecycle stage, and evaluation standards in scope.",
    "Name the device/family, intended use, and whether this BEP covers design selection or finished-device evaluation."
  ),
  sec(
    "bep_contact",
    "Contact categorization",
    "ISO 10993-1 contact nature and duration that drive endpoint selection.",
    "Record nature of body contact, contact duration, and product class. Cite the matrix row used.",
    ["Nature of contact", "Duration", "Product class", "Matrix basis", "Notes"]
  ),
  sec(
    "bep_materials",
    "Materials in scope",
    "Patient-contacting and fluid-path materials covered by this plan.",
    "List each material/grade with supplier and contact group.",
    [
      "Component / part",
      "Material / grade",
      "Supplier",
      "Contact group",
      "Regulatory flag",
      "Notes",
    ]
  ),
  sec(
    "bep_endpoints",
    "Endpoint plan",
    "Which biological endpoints are required, waived, or deferred.",
    "Mark each endpoint ● required, ◐ conditional, or – not applicable, with the test or waiver rationale.",
    ["Endpoint", "Standard", "Need (●/◐/–)", "Test / waive", "Rationale"]
  ),
  sec(
    "bep_chemistry",
    "Chemistry and toxicology path",
    "Extractables/leachables and toxicological risk assessment approach.",
    "State extraction solvents, analytical methods, and how TRA will close gaps without defaulting to animal tests."
  ),
  sec(
    "bep_schedule",
    "Evidence schedule",
    "What exists today, what must be generated, and who owns each gap.",
    "List existing reports, planned studies, labs, and target dates.",
    ["Evidence item", "Status", "Owner", "Lab / source", "Target date"]
  ),
  sec(
    "bep_approvals",
    "Approvals",
    "BEP approval before testing or design freeze.",
    "Record R&D, RA, and toxicology/biocompatibility sign-off.",
    APPROVALS
  ),
];

export const CHEMICAL_CHARACTERIZATION_REPORT_SECTIONS: readonly DemoTiptapSection[] =
  [
    sec(
      "ccr_purpose",
      "Purpose and scope",
      "Which materials and contact conditions this characterization covers.",
      "Name the device/family, materials, extraction conditions, and applicable standards (ISO 10993-18)."
    ),
    sec(
      "ccr_samples",
      "Sample description",
      "Parts, lots, surface area, and extraction ratios.",
      "Document sample identity, manufacturing state, and extraction ratio basis.",
      [
        "Sample ID",
        "Part / material",
        "Lot / rev",
        "Surface area / mass",
        "Extraction ratio",
        "Notes",
      ]
    ),
    sec(
      "ccr_methods",
      "Extraction and analytical methods",
      "Solvents, temperatures, times, and instruments used.",
      "List polar/mid-polar/non-polar extractions and GC-MS / LC-MS / ICP methods.",
      [
        "Method",
        "Solvent / technique",
        "Conditions",
        "Instrument",
        "LOD / LOQ",
        "Reference",
      ]
    ),
    sec(
      "ccr_results",
      "Extractables results",
      "Identified and unidentified extractables above reporting thresholds.",
      "Tabulate compounds with estimated concentration and confidence of identification.",
      [
        "Compound / UOI",
        "CAS",
        "Estimated conc.",
        "Confidence",
        "Method",
        "Toxicology follow-up?",
      ]
    ),
    sec(
      "ccr_interpretation",
      "Interpretation",
      "How results feed the toxicological risk assessment and material selection.",
      "State which extractables are of concern, which need TRA, and design implications."
    ),
    sec(
      "ccr_limitations",
      "Limitations and deviations",
      "Method gaps, unidentified peaks, and protocol deviations.",
      "Record unknowns above threshold, missing methods, and how they are controlled."
    ),
    sec(
      "ccr_approvals",
      "Approvals",
      "Chemistry and RA acceptance of the characterization package.",
      "Record analytical chemistry, toxicology, and RA sign-off.",
      APPROVALS
    ),
  ];

export const DEMO_TIPTAP_SECTIONS_BY_TEMPLATE_ID: Record<
  string,
  readonly DemoTiptapSection[]
> = {
  "supplier-control-procedure": SUPPLIER_CONTROL_PROCEDURE_SECTIONS,
  "supplier-risk-classification": SUPPLIER_RISK_CLASSIFICATION_SECTIONS,
  "approved-supplier-list": APPROVED_SUPPLIER_LIST_SECTIONS,
  "user-requirements": USER_REQUIREMENTS_SECTIONS,
  "design-specs": DESIGN_SPECS_SECTIONS,
  dfmea: DFMEA_SECTIONS,
  "process-flow-diagram": PROCESS_FLOW_DIAGRAM_SECTIONS,
  "equipment-qualification-plan": EQUIPMENT_QUALIFICATION_PLAN_SECTIONS,
  "equipment-qualification-report": EQUIPMENT_QUALIFICATION_REPORT_SECTIONS,
  capa: CAPA_SECTIONS,
  "change-control": CHANGE_CONTROL_SECTIONS,
  "document-template-transfer": DOCUMENT_TEMPLATE_TRANSFER_SECTIONS,
  "dhf-dmr-transfer": DHF_DMR_TRANSFER_SECTIONS,
  "risk-file-transfer": RISK_FILE_TRANSFER_SECTIONS,
  "biological-evaluation-plan": BIOLOGICAL_EVALUATION_PLAN_SECTIONS,
  "chemical-characterization-report": CHEMICAL_CHARACTERIZATION_REPORT_SECTIONS,
};

const ALL_DEMO_TIPTAP_SECTIONS: readonly DemoTiptapSection[] = Object.values(
  DEMO_TIPTAP_SECTIONS_BY_TEMPLATE_ID
).flat();

const DEMO_TIPTAP_KEY_SET = new Set(ALL_DEMO_TIPTAP_SECTIONS.map((s) => s.key));

export function allDemoTiptapSections(): readonly DemoTiptapSection[] {
  return ALL_DEMO_TIPTAP_SECTIONS;
}

export function allDemoTiptapSectionKeys(): readonly string[] {
  return ALL_DEMO_TIPTAP_SECTIONS.map((s) => s.key);
}

export function isDemoTiptapSectionKey(key: string): boolean {
  return DEMO_TIPTAP_KEY_SET.has(key);
}

export function demoTiptapSectionByKey(
  key: string
): DemoTiptapSection | undefined {
  return ALL_DEMO_TIPTAP_SECTIONS.find((s) => s.key === key);
}

export function demoTiptapSectionsFromMetadata(
  metadata?: Record<string, unknown> | null
): readonly DemoTiptapSection[] | null {
  if (!metadata || typeof metadata !== "object") return null;
  const id = metadata.demoTemplateId;
  if (typeof id !== "string" || !id) return null;
  return DEMO_TIPTAP_SECTIONS_BY_TEMPLATE_ID[id] ?? null;
}

/**
 * New complete-template reports seed titled boxes and omit `body`.
 * Legacy complete-template reports still have a `body` row — keep that editor.
 */
export function shouldUseDemoTiptapWorkspace(
  metadata?: Record<string, unknown> | null,
  liveSectionKeys?: readonly string[]
): boolean {
  if (liveSectionKeys?.includes("body")) return false;
  if (demoTiptapSectionsFromMetadata(metadata)) return true;
  return Boolean(
    liveSectionKeys?.some((key) => isDemoTiptapSectionKey(key))
  );
}

export function demoTiptapWorkspaceSections(
  metadata?: Record<string, unknown> | null,
  liveSectionKeys?: readonly string[]
): readonly DemoTiptapSection[] | null {
  if (!shouldUseDemoTiptapWorkspace(metadata, liveSectionKeys)) return null;
  const fromMeta = demoTiptapSectionsFromMetadata(metadata);
  if (fromMeta) return fromMeta;
  if (!liveSectionKeys) return null;
  const live = new Set(liveSectionKeys);
  const matched = ALL_DEMO_TIPTAP_SECTIONS.filter((s) => live.has(s.key));
  return matched.length > 0 ? matched : null;
}

export const DEMO_TIPTAP_NARRATIVE_FIELDS: Record<string, readonly ["narrative"]> =
  Object.fromEntries(
    ALL_DEMO_TIPTAP_SECTIONS.map((s) => [s.key, ["narrative"] as const])
  );
