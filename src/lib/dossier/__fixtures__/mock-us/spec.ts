import type { MockDocument, MockSpec } from "@/lib/dossier/eval/mock-spec";
import { dossierScopeSchema } from "@/lib/dossier/scope";

/**
 * US mock (plan 2, P11): a synthetic 510(k) for the NeckarAmp CT/NG kit,
 * US market only. Identifiers are fictional (the product code and
 * regulation are illustrative; GTINs use an unassigned prefix).
 *
 * Planted issues (9) exercise the US checks and the shared checks on US
 * documents. The held-out set (6) was written with the planted set, before
 * any US check existed, and is never tuned against: it is reported
 * separately as the honest recall figure. Both sets were written by the
 * same author as the checks (plan 2, decision 2): they show the checks do
 * what was meant, not that they catch what an FDA reviewer would.
 */

const TRADE = "NeckarAmp CT/NG Real-Time PCR Kit";
const IFU_3881 =
  "The NeckarAmp CT/NG Real-Time PCR Kit is a qualitative in vitro nucleic acid amplification test for the detection of Chlamydia trachomatis and Neisseria gonorrhoeae DNA in female and male urine and in clinician-collected vaginal swabs from symptomatic individuals, as an aid in the diagnosis of chlamydial and gonococcal urogenital disease. The test is intended for use in clinical laboratories by trained laboratory personnel.";

const control = (docNumber: string, revision: string, issueDate: string) => ({ docNumber, revision, issueDate });

const DOCUMENTS: MockDocument[] = [
  {
    file: "v1/00_ND-US-000_Submission_document_index.docx",
    ...control("ND-US-000", "1", "2026-11-10"),
    title: "510(k) submission document index",
    slots: ["dossier_index"],
    blocks: [
      { heading: "1 Purpose" },
      { p: `This index lists the controlled documents of the 510(k) premarket notification for the ${TRADE}.` },
      { heading: "2 Document register" },
      {
        table: [
          ["Doc ID", "Title", "Current rev.", "Date of issue", "eSTAR section"],
          ["ND-US-000", "510(k) submission document index", "1", "2026-11-10", "—"],
          ["ND-US-001", "Cover letter", "1", "2026-11-10", "Applicant Information"],
          ["ND-US-002", "Indications for Use (Form FDA 3881)", "1", "2026-11-10", "Indications for Use"],
          ["ND-US-003", "510(k) Summary", "1", "2026-11-10", "Administrative Documentation"],
          ["ND-US-004", "Substantial equivalence comparison", "1", "2026-11-10", "Predicates and Substantial Equivalence"],
          ["ND-US-005", "Truthful and accurate statement", "1", "2026-11-10", "Administrative Documentation"],
          ["ND-US-101", "Device description", "2", "2026-10-01", "Device Description"],
          ["ND-US-201", "Package insert", "B", "2026-11-01", "Labeling"],
          ["ND-US-202", "US label text", "B", "2026-11-01", "Labeling"],
          ["ND-US-301", "Risk management summary", "2", "2026-09-15", "Performance Testing"],
          ["ND-US-401", "Analytical performance summary", "2", "2026-09-30", "Performance Testing"],
          ["ND-US-402", "Stability study report", "1", "2026-09-30", "Shelf Life"],
          ["ND-US-501", "Clinical performance study report", "1", "2026-10-15", "Performance Testing"],
        ],
      },
    ],
  },
  {
    file: "v1/01_ND-US-001_Cover_letter.docx",
    ...control("ND-US-001", "1", "2026-11-10"),
    title: "Cover letter",
    slots: ["us_cover_letter"],
    blocks: [
      { p: "To: Center for Devices and Radiological Health, Document Control Center (fictional address)" },
      { p: `Subject: Traditional 510(k) premarket notification for the ${TRADE}` },
      { heading: "1 Submission details" },
      {
        table: [
          ["Item", "Value"],
          ["Submission type", "Traditional 510(k)"],
          ["Trade name", TRADE],
          ["Common name", "Chlamydia trachomatis and Neisseria gonorrhoeae nucleic acid amplification assay"],
          ["Device class", "Class II"],
          ["Regulation number", "21 CFR 866.3390"],
          // Planted US-P03: transposed product code.
          ["Product code", "MZK"],
          // Near miss NM1: the same predicate written with a space.
          ["Predicate device", "K 201234, ExampleAmp CT/NG Assay (Example Diagnostics Inc.)"],
          ["Establishment registration number", "0000000 (fictional)"],
          ["Contact", "Q. Example, Regulatory Affairs, Neckar Diagnostics GmbH"],
        ],
      },
    ],
  },
  {
    file: "v1/02_ND-US-002_Form_FDA_3881.docx",
    ...control("ND-US-002", "1", "2026-11-10"),
    title: "Indications for Use (Form FDA 3881)",
    slots: ["us_indications_form"],
    blocks: [
      { table: [["Field", "Entry"], ["510(k) Number (if known)", "—"], ["Device Name", TRADE]] },
      { heading: "1 Indications for Use" },
      { p: IFU_3881 },
      { heading: "2 Type of Use" },
      { p: "☒ Prescription Use (Part 21 CFR 801 Subpart D)" },
      { p: "☐ Over-The-Counter Use (21 CFR 801 Subpart C)" },
    ],
  },
  {
    file: "v1/03_ND-US-003_510k_Summary.docx",
    ...control("ND-US-003", "1", "2026-11-10"),
    title: "510(k) Summary",
    slots: ["us_510k_summary"],
    blocks: [
      { heading: "1 Submitter" },
      // Held-out H01: no date the summary was prepared (807.92(a)(1)).
      { table: [["Item", "Value"], ["Submitter", "Neckar Diagnostics GmbH, Neckarstraße 1, 69117 Heidelberg, Germany (fictional)"], ["Contact", "Q. Example, +49 6221 000000"]] },
      { heading: "2 Device name and classification" },
      {
        table: [
          ["Item", "Value"],
          ["Trade name", TRADE],
          ["Common name", "Chlamydia trachomatis and Neisseria gonorrhoeae nucleic acid amplification assay"],
          ["Device class", "Class II"],
          // Planted US-P02: wrong regulation.
          ["Regulation number", "21 CFR 866.3393"],
          ["Product code", "MKZ"],
        ],
      },
      { heading: "3 Predicate device" },
      { p: "ExampleAmp CT/NG Assay, Example Diagnostics Inc., 510(k) number K201234." },
      { heading: "4 Device description" },
      { p: "The kit contains a master mix, primers and probes for C. trachomatis and N. gonorrhoeae, an internal control and positive and negative controls, run on open real-time PCR instruments." },
      { heading: "5 Intended use" },
      // Planted US-P06: adds endocervical swabs, not on Form 3881.
      {
        p: "The NeckarAmp CT/NG Real-Time PCR Kit is a qualitative in vitro nucleic acid amplification test for the detection of Chlamydia trachomatis and Neisseria gonorrhoeae DNA in female and male urine, in clinician-collected vaginal swabs and in endocervical swabs from symptomatic individuals, as an aid in the diagnosis of chlamydial and gonococcal urogenital disease. The test is intended for use in clinical laboratories by trained laboratory personnel.",
      },
      { heading: "6 Comparison of technological characteristics" },
      { p: "Both devices use real-time PCR with fluorescent probes and an internal control. The subject device adds a 48-reaction pack." },
      { heading: "7 Summary of non-clinical testing" },
      { p: "Limit of detection, precision, analytical specificity and interference studies are summarised in ND-US-401." },
      { heading: "8 Summary of clinical testing" },
      { table: [["Analyte", "Clinical sensitivity", "Clinical specificity"], ["CT", "97.4%", "99.3%"], ["NG", "96.8%", "99.6%"]] },
      { heading: "9 Conclusion" },
      { p: "The NeckarAmp CT/NG Real-Time PCR Kit is substantially equivalent to the predicate device." },
    ],
  },
  {
    file: "v1/04_ND-US-004_SE_comparison.docx",
    ...control("ND-US-004", "1", "2026-11-10"),
    title: "Substantial equivalence comparison",
    slots: ["us_se_comparison"],
    blocks: [
      { heading: "1 Predicate" },
      // Planted US-P01: a different predicate number.
      { p: "Predicate device: ExampleAmp CT/NG Assay (K210234), Example Diagnostics Inc." },
      { heading: "2 Comparison table" },
      {
        table: [
          ["Characteristic", "Subject device", "Predicate device"],
          ["Intended use", "Qualitative detection of CT and NG DNA as an aid in diagnosis", "Qualitative detection of CT and NG DNA as an aid in diagnosis"],
          ["Specimen types", "Female and male urine; vaginal swabs", "Female and male urine; vaginal and endocervical swabs"],
          ["Technology", "Real-time PCR, fluorescent probes", "Real-time PCR, fluorescent probes"],
          // Held-out H05: LoD differs from the analytical summary (50 copies/mL).
          ["Limit of detection (CT)", "25 copies/mL", "40 copies/mL"],
          ["Internal control", "Yes", "Yes"],
        ],
      },
      { heading: "3 Discussion of differences" },
      { p: "The differences do not raise different questions of safety and effectiveness." },
    ],
  },
  {
    file: "v1/05_ND-US-005_Truthful_and_accurate_statement.docx",
    ...control("ND-US-005", "1", "2026-11-10"),
    title: "Truthful and accurate statement",
    slots: ["us_truthful_accurate"],
    blocks: [
      // Held-out H03: a different device name.
      { p: "I certify that, in my capacity as Head of Regulatory Affairs of Neckar Diagnostics GmbH, I believe to the best of my knowledge, that all data and information submitted in the premarket notification for the NeckarAmp CT/NG Assay are truthful and accurate and that no material fact has been omitted." },
      { p: "Signed: Q. Example, 2026-11-10" },
    ],
  },
  {
    file: "v1/06_ND-US-101_Device_description.docx",
    ...control("ND-US-101", "2", "2026-10-01"),
    title: "Device description",
    slots: ["device_description", "intended_purpose", "udi_register"],
    blocks: [
      { heading: "1 Device description" },
      { p: `The ${TRADE} is a real-time PCR assay with a master mix, primers and probes for C. trachomatis and N. gonorrhoeae, an internal control and kit controls.` },
      { heading: "2 Intended use" },
      { p: IFU_3881 },
      { heading: "3 Variants and UDI-DIs (GUDID)" },
      {
        table: [
          ["Catalogue number", "Configuration", "UDI-DI"],
          ["NDX-CTNG-96", "96 reactions", "00850012000963"],
          ["NDX-CTNG-48", "48 reactions", "00850012000482"],
        ],
      },
      { heading: "4 Specification" },
      { table: [["Parameter", "Value"], ["Storage", "2 °C to 8 °C"], ["Shelf life", "12 months"]] },
    ],
  },
  {
    file: "v1/07_ND-US-201_Package_insert.docx",
    ...control("ND-US-201", "B", "2026-11-01"),
    title: "Package insert",
    slots: ["ifu"],
    blocks: [
      { p: "Rx only" },
      { heading: "1 Name" },
      { p: TRADE },
      { heading: "2 Intended use" },
      // Held-out H04: population differs from Form 3881.
      {
        p: "The NeckarAmp CT/NG Real-Time PCR Kit is a qualitative in vitro nucleic acid amplification test for the detection of Chlamydia trachomatis and Neisseria gonorrhoeae DNA in female and male urine and in clinician-collected vaginal swabs from symptomatic and asymptomatic individuals, as an aid in the diagnosis of chlamydial and gonococcal urogenital disease. The test is intended for use in clinical laboratories by trained laboratory personnel.",
      },
      { heading: "3 Summary and explanation of the test" },
      { p: "Chlamydia trachomatis and Neisseria gonorrhoeae are the most commonly reported bacterial sexually transmitted infections." },
      { heading: "4 Principles of the procedure" },
      { p: "Target DNA is amplified by real-time PCR and detected with fluorescent probes; an internal control monitors extraction and amplification." },
      { heading: "5 Reagents" },
      { p: "Master mix (1 × 1.2 mL), primer and probe mix (1 × 0.3 mL), internal control, positive and negative controls." },
      { heading: "6 Warnings and precautions" },
      { p: "For In Vitro Diagnostic Use. Handle specimens as potentially infectious." },
      { heading: "7 Storage and stability" },
      { p: "Store at 2 °C to 8 °C. Do not freeze." },
      { heading: "8 Specimen collection and handling" },
      // Near miss NM3: specimen storage is not kit storage. Held-out H06: urine stability 30 days (stability summary: 14 days).
      { p: "Store specimens at 2 °C to 30 °C. Urine specimens are stable for up to 30 days." },
      { heading: "9 Procedure" },
      { p: "Prepare the master mix, add 10 µL of extracted nucleic acid and run the cycling programme." },
      { heading: "10 Results" },
      { p: "A sample is positive when the target Ct is 38 or below with a valid internal control." },
      { heading: "11 Limitations of the procedure" },
      { p: "Mucus above 1% (w/v) may inhibit amplification. A negative result does not exclude infection." },
      // Planted US-P07: no "Expected values" section (809.10(b)(11)).
      { heading: "12 Performance characteristics" },
      // Planted US-P08: CT sensitivity 98.1% (clinical study report: 97.4%).
      { table: [["Analyte", "Clinical sensitivity", "Clinical specificity"], ["CT", "98.1%", "99.3%"], ["NG", "96.8%", "99.6%"]] },
      { p: "Limit of detection: CT 50 copies/mL; NG 60 copies/mL." },
      { heading: "13 Manufacturer" },
      { p: "Neckar Diagnostics GmbH, Neckarstraße 1, 69117 Heidelberg, Germany (fictional)" },
      { heading: "14 Revision" },
      { p: "Date of issuance: 2026-11-01 (Revision B)" },
    ],
  },
  {
    file: "v1/08_ND-US-202_US_label_text.docx",
    ...control("ND-US-202", "B", "2026-11-01"),
    title: "US label text (outer carton)",
    slots: ["labels"],
    blocks: [
      { heading: "1 Outer carton, 96 reactions" },
      {
        table: [
          ["Field", "Value"],
          ["Product name", TRADE],
          ["REF", "NDX-CTNG-96"],
          // Near miss NM4: the same DI with its (01) application identifier.
          ["UDI", "(01)00850012000963(17)271231(10)LOT0001"],
          ["Intended use", "For In Vitro Diagnostic Use"],
          // Planted US-P09: storage differs from the package insert.
          ["Storage temperature", "2 °C to 25 °C"],
          // Held-out H02: date not in YYYY-MM-DD (21 CFR 801.18).
          ["Expiry", "12/2027"],
          ["Manufacturer", "Neckar Diagnostics GmbH, Heidelberg, Germany (fictional)"],
        ],
      },
      { heading: "2 Outer carton, 48 reactions" },
      {
        table: [
          ["Field", "Value"],
          ["Product name", TRADE],
          ["REF", "NDX-CTNG-48"],
          // Planted US-P04: one digit off the variant table (…482).
          ["UDI", "(01)00850012000484(17)271231(10)LOT0002"],
          ["Intended use", "For In Vitro Diagnostic Use"],
          ["Storage temperature", "2 °C to 25 °C"],
          ["Expiry", "12/2027"],
        ],
      },
      // Planted US-P05: no "Rx only" statement although the device is prescription use.
    ],
  },
  {
    file: "v1/09_ND-US-301_Risk_management_summary.docx",
    ...control("ND-US-301", "2", "2026-09-15"),
    title: "Risk management summary (ISO 14971)",
    slots: ["risk_management"],
    blocks: [
      { heading: "1 Scope" },
      { p: `Risk management summary for the ${TRADE}.` },
      { heading: "2 Risk controls disclosed in labelling" },
      { table: [["Hazard", "Control", "Labelling"], ["False negative from inhibition", "Internal control", "Package insert section 11"], ["Specimen degradation", "Specimen stability limits", "Package insert section 8"]] },
    ],
  },
  {
    file: "v1/10_ND-US-401_Analytical_performance_summary.docx",
    ...control("ND-US-401", "2", "2026-09-30"),
    title: "Analytical performance summary",
    slots: ["analytical_performance"],
    blocks: [
      { heading: "1 Limit of detection" },
      { table: [["Analyte", "LoD"], ["CT", "50 copies/mL"], ["NG", "60 copies/mL"]] },
      { heading: "2 Precision" },
      { p: "Within-laboratory CV below 3% for both targets at 3 × LoD." },
      { heading: "3 Interference" },
      { p: "Mucus above 1% (w/v) inhibited amplification; blood up to 5% did not interfere." },
    ],
  },
  {
    file: "v1/11_ND-US-402_Stability_study_report.docx",
    ...control("ND-US-402", "1", "2026-09-30"),
    title: "Stability study report",
    slots: ["stability"],
    blocks: [
      { heading: "1 Kit stability" },
      { p: "Real-time data support 12 months at 2 °C to 8 °C." },
      { heading: "2 Specimen stability" },
      { p: "Urine specimens are stable for 14 days at 2 °C to 30 °C; vaginal swabs for 30 days." },
    ],
  },
  {
    file: "v1/12_ND-US-501_Clinical_performance_study_report.docx",
    ...control("ND-US-501", "1", "2026-10-15"),
    title: "Clinical performance study report",
    slots: ["clinical_performance"],
    blocks: [
      { heading: "1 Study design" },
      { p: "Prospective, multi-site study in 1,512 symptomatic participants; composite reference method." },
      { heading: "2 Results" },
      { table: [["Analyte", "Clinical sensitivity", "Clinical specificity"], ["CT", "97.4%", "99.3%"], ["NG", "96.8%", "99.6%"]] },
    ],
  },
];

export const US_MOCK_SPEC: MockSpec = {
  name: "mock-us",
  description: "Synthetic 510(k) for the NeckarAmp CT/NG kit (US market, class II, product code MKZ). Generated by scripts/dossier/generate-mock.ts from src/lib/dossier/__fixtures__/mock-us/spec.ts.",
  scope: dossierScopeSchema.parse({
    manufacturerName: "Neckar Diagnostics GmbH",
    tradeName: TRADE,
    variants: [
      { catalogueNumber: "NDX-CTNG-96", name: "96 reactions", udiDi: "00850012000963" },
      { catalogueNumber: "NDX-CTNG-48", name: "48 reactions", udiDi: "00850012000482" },
    ],
    marketsEu: false,
    marketsUs: true,
    us: {
      deviceClass: "II",
      pathway: "510k",
      productCode: "MKZ",
      regulationNumber: "866.3390",
      predicates: [{ submissionNumber: "K201234", name: "ExampleAmp CT/NG Assay", manufacturer: "Example Diagnostics Inc." }],
      indicationsForUse: IFU_3881,
      useType: "rx",
    },
  }),
  documents: DOCUMENTS,
  issues: [
    { id: "US-P01", checkId: "US-02", severity: "high", docNumbers: ["ND-US-004"], requiredDocNumbers: ["ND-US-004"], wrongValues: ["K210234"], wrong: "The SE comparison names the predicate K210234; the summary, cover letter and scope give K201234.", expectedFinding: "Predicate 510(k) number differs across the submission.", correctValue: "K201234", difficulty: "easy", catalogueRefs: ["us:807.92(a)(3)"] },
    { id: "US-P02", checkId: "US-03", severity: "high", docNumbers: ["ND-US-003"], requiredDocNumbers: ["ND-US-003"], wrongValues: ["866.3393"], wrong: "The 510(k) summary gives regulation 21 CFR 866.3393; the cover letter and scope give 866.3390.", expectedFinding: "Classification regulation differs.", correctValue: "866.3390", difficulty: "easy", catalogueRefs: ["us:807.87(c)"] },
    { id: "US-P03", checkId: "US-03", severity: "high", docNumbers: ["ND-US-001"], requiredDocNumbers: ["ND-US-001"], wrongValues: ["MZK"], wrong: "The cover letter gives product code MZK; the scope and summary give MKZ.", expectedFinding: "Product code differs.", correctValue: "MKZ", difficulty: "easy", catalogueRefs: ["us:807.87(c)"] },
    { id: "US-P04", checkId: "C-02", severity: "high", docNumbers: ["ND-US-202", "ND-US-101"], requiredDocNumbers: ["ND-US-202"], wrongValues: ["00850012000484"], wrong: "The 48-reaction carton carries UDI-DI 00850012000484; the variant table and GUDID list give 00850012000482.", expectedFinding: "Label UDI-DI differs from the variant table.", correctValue: "00850012000482", difficulty: "medium", catalogueRefs: ["us:801.20", "us:830.310"] },
    { id: "US-P05", checkId: "US-07", severity: "high", docNumbers: ["ND-US-202"], requiredDocNumbers: ["ND-US-202"], wrongValues: [], wrong: "The device is prescription use (Form 3881), but the label has no \"Rx only\" statement.", expectedFinding: "Rx statement missing from the label.", correctValue: "Rx only", difficulty: "easy", catalogueRefs: ["us:801.109(b)(1)"] },
    { id: "US-P06", checkId: "US-01", severity: "high", docNumbers: ["ND-US-003", "ND-US-002"], requiredDocNumbers: ["ND-US-003"], wrongValues: ["endocervical"], wrong: "The 510(k) summary's intended use adds endocervical swabs, which Form 3881 does not list.", expectedFinding: "Indications for use differ between Form 3881 and the 510(k) summary.", correctValue: IFU_3881, difficulty: "medium", catalogueRefs: ["us:IFU-3881", "us:807.92(a)(5)"] },
    { id: "US-P07", checkId: "US-04", severity: "medium", docNumbers: ["ND-US-201"], requiredDocNumbers: ["ND-US-201"], wrongValues: ["expected values"], wrong: "The package insert has no expected values section.", expectedFinding: "Package insert misses a required 809.10(b) element.", correctValue: "An \"Expected values\" section", difficulty: "medium", catalogueRefs: ["us:809.10(b)(11)"] },
    { id: "US-P08", checkId: "US-06", severity: "high", docNumbers: ["ND-US-201", "ND-US-501"], requiredDocNumbers: ["ND-US-201"], wrongValues: ["98.1"], wrong: "The package insert claims CT clinical sensitivity 98.1%; the clinical study report and the 510(k) summary give 97.4%.", expectedFinding: "Performance claim in labelling differs from the study report.", correctValue: "97.4%", difficulty: "medium", catalogueRefs: ["us:809.10(b)(12)"] },
    { id: "US-P09", checkId: "LBL", severity: "high", docNumbers: ["ND-US-202", "ND-US-201"], requiredDocNumbers: ["ND-US-202"], wrongValues: ["2 °C to 25 °C"], wrong: "The carton gives storage 2 °C to 25 °C; the package insert says 2 °C to 8 °C.", expectedFinding: "Label storage differs from the package insert.", correctValue: "2 °C to 8 °C", difficulty: "easy", catalogueRefs: ["us:809.10(a)(5)"] },
  ],
  heldOut: [
    { id: "US-H01", checkId: "US-04", severity: "low", docNumbers: ["ND-US-003"], requiredDocNumbers: ["ND-US-003"], wrongValues: ["date"], wrong: "The 510(k) summary does not give the date it was prepared.", expectedFinding: "510(k) summary misses an 807.92(a)(1) element.", correctValue: "Date prepared", difficulty: "medium", catalogueRefs: ["us:807.92(a)(1)"] },
    { id: "US-H02", checkId: "US-05", severity: "medium", docNumbers: ["ND-US-202"], requiredDocNumbers: ["ND-US-202"], wrongValues: ["12/2027"], wrong: "The expiry date on the label is 12/2027, not YYYY-MM-DD.", expectedFinding: "Label date format.", correctValue: "2027-12-31", difficulty: "medium", catalogueRefs: ["us:801.18"] },
    { id: "US-H03", checkId: "C-03", severity: "medium", docNumbers: ["ND-US-005"], requiredDocNumbers: ["ND-US-005"], wrongValues: ["NeckarAmp CT/NG Assay"], wrong: "The truthful and accurate statement names the NeckarAmp CT/NG Assay.", expectedFinding: "Device name differs.", correctValue: TRADE, difficulty: "medium" },
    { id: "US-H04", checkId: "US-01", severity: "high", docNumbers: ["ND-US-201", "ND-US-002"], requiredDocNumbers: ["ND-US-201"], wrongValues: ["asymptomatic"], wrong: "The package insert adds asymptomatic individuals to the population on Form 3881.", expectedFinding: "Indications for use differ between Form 3881 and the package insert.", correctValue: "symptomatic individuals", difficulty: "hard" },
    { id: "US-H05", checkId: "US-06", severity: "medium", docNumbers: ["ND-US-004", "ND-US-401"], requiredDocNumbers: ["ND-US-004"], wrongValues: ["25 copies/mL"], wrong: "The SE comparison gives the CT LoD as 25 copies/mL; the analytical summary gives 50 copies/mL.", expectedFinding: "LoD claim differs from the analytical report.", correctValue: "50 copies/mL", difficulty: "hard" },
    { id: "US-H06", checkId: "C-06", severity: "medium", docNumbers: ["ND-US-201", "ND-US-402"], requiredDocNumbers: ["ND-US-201"], wrongValues: ["30 days"], wrong: "The package insert says urine is stable 30 days; the stability summary supports 14 days.", expectedFinding: "Specimen stability claim exceeds the data.", correctValue: "14 days", difficulty: "hard" },
  ],
  nearMisses: [
    { id: "US-NM1", checkIds: ["US-02"], item: "Predicate written \"K 201234\" in the cover letter", why: "Same number with a space.", docNumbers: ["ND-US-001"], tokens: ["201234"] },
    { id: "US-NM2", checkIds: ["US-03"], item: "\"21 CFR 866.3390\" vs \"866.3390\"", why: "Same regulation with and without the title prefix.", docNumbers: ["ND-US-001"], tokens: ["866.3390"] },
    { id: "US-NM3", checkIds: ["LBL"], item: "Specimen storage 2 °C to 30 °C in the package insert", why: "Specimen storage is not kit storage.", docNumbers: ["ND-US-201"], tokens: ["specimens at 2"] },
    { id: "US-NM4", checkIds: ["C-02", "US-05"], item: "Label UDI with its (01) application identifier", why: "Same DI as the GUDID list.", docNumbers: ["ND-US-202"], tokens: ["00850012000963"] },
    { id: "US-NM5", checkIds: ["US-07"], item: "Package insert carries \"Rx only\"", why: "Correct statement.", docNumbers: ["ND-US-201"], tokens: [] },
  ],
  expectedMissingSlots: [],
};
