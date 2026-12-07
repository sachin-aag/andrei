import type { MockDocument, MockSpec } from "@/lib/dossier/eval/mock-spec";
import { dossierScopeSchema } from "@/lib/dossier/scope";

/**
 * MDR mock (plan 2, P18): a synthetic technical documentation file for a
 * class III, implantable, sterile, single-use spinal interbody fusion cage
 * (Annex VIII Rule 8: implantable devices in contact with the spinal column).
 * Every name, number and result is fictional; GTINs use an unassigned
 * prefix.
 *
 * Planted issues (15) exercise the carry-over rule checks on MDR documents
 * and the MDR checks M-01 … M-09. The held-out set (6) was written with the
 * planted set, before any MDR check existed, and is never tuned against.
 * Both sets were written by the same author as the checks (plan 2,
 * decision 2): they show the checks do what was meant, not that they catch
 * what a notified body would.
 */

const TRADE = "VertaFix PEEK Interbody Fusion Cage";
const MANUFACTURER = "Neckar Orthopaedics GmbH";
const BUDI = "426000012VFCAGEPEEK7X";
const NB = "9999";
const CERT = "MDR-9999-0042";

const control = (docNumber: string, revision: string, issueDate: string) => ({ docNumber, revision, issueDate });

const INDICATIONS = [
  "Lumbar degenerative disc disease at one or two contiguous levels from L2 to S1",
  "Degenerative spondylolisthesis up to grade I at the treated level",
  "Recurrent disc herniation with segmental instability",
];
const CONTRAINDICATIONS = ["Active systemic or local infection", "Severe osteoporosis", "Known allergy to PEEK or tantalum"];
const VARIANTS = [
  ["VF-0810", "Height 8 mm, lordosis 10°", "04260000120018"],
  ["VF-1010", "Height 10 mm, lordosis 10°", "04260000120025"],
  ["VF-1210", "Height 12 mm, lordosis 10°", "04260000120032"],
  ["VF-1410", "Height 14 mm, lordosis 10°", "04260000120049"],
];

const DOCUMENTS: MockDocument[] = [
  {
    file: "v1/00_ND-MD-000_Technical_documentation_index.docx",
    ...control("ND-MD-000", "3", "2026-11-20"),
    title: "Technical documentation index",
    slots: ["dossier_index"],
    blocks: [
      { heading: "1 Purpose" },
      { p: `This index lists the controlled documents of the MDR technical documentation for the ${TRADE}.` },
      { heading: "2 Document register" },
      {
        table: [
          ["Doc ID", "Title", "Current rev.", "Date of issue", "Annex / Article"],
          ["ND-MD-000", "Technical documentation index", "3", "2026-11-20", "Annex II"],
          ["ND-MD-101", "Device description and specification", "4", "2026-10-01", "Annex II 1"],
          ["ND-MD-102", "Classification rationale", "2", "2026-06-15", "Annex VIII"],
          ["ND-MD-103", "Accessories and previous generations", "1", "2026-06-15", "Annex II 1.2"],
          ["ND-MD-104", "Design specification", "3", "2026-08-01", "Annex II 3"],
          ["ND-MD-105", "Manufacturing process description and sites", "2", "2026-08-01", "Annex II 3"],
          ["ND-MD-201", "Instructions for use", "D", "2026-11-01", "Annex I 23.4"],
          ["ND-MD-202", "Label text", "D", "2026-11-01", "Annex I 23.2"],
          ["ND-MD-203", "Implant card and patient information", "B", "2026-11-01", "Article 18"],
          ["ND-MD-204", "Summary of safety and clinical performance", "2", "2026-11-05", "Article 32"],
          ["ND-MD-301", "EU declaration of conformity", "2", "2026-11-15", "Annex IV"],
          ["ND-MD-302", "Notified body certificate", "1", "2025-03-01", "Annex XII"],
          ["ND-MD-303", "Application form for conformity assessment", "1", "2026-11-18", "Annex IX"],
          ["ND-MD-401", "GSPR checklist", "5", "2026-11-10", "Annex II 4"],
          ["ND-MD-501", "Risk management report", "4", "2026-10-20", "Annex II 5"],
          ["ND-MD-601", "Bench testing report", "3", "2026-07-30", "Annex II 6.1"],
          ["ND-MD-602", "Biological evaluation report", "2", "2026-07-15", "Annex II 6.1"],
          ["ND-MD-603", "Sterilisation and packaging validation", "2", "2026-07-01", "Annex II 6.2(e)"],
          ["ND-MD-604", "Shelf life and ageing study report", "2", "2026-09-10", "Annex II 6.1"],
          ["ND-MD-701", "Clinical evaluation plan", "2", "2026-05-02", "Annex XIV Part A"],
          ["ND-MD-702", "Clinical evaluation report", "3", "2026-10-30", "Article 61"],
          ["ND-MD-801", "PMS plan", "2", "2026-06-01", "Annex III 1.1"],
          ["ND-MD-802", "PMCF plan", "2", "2026-06-01", "Annex XIV Part B"],
          ["ND-MD-803", "Periodic safety update report", "1", "2026-09-30", "Article 86"],
        ],
      },
      // Planted MDR-P15: no usability engineering file is listed or uploaded.
    ],
  },
  {
    file: "v1/01_ND-MD-101_Device_description_and_specification.docx",
    ...control("ND-MD-101", "4", "2026-10-01"),
    title: "Device description and specification",
    slots: ["device_description", "intended_purpose", "udi_register"],
    blocks: [
      { heading: "1 Administrative data" },
      {
        table: [
          ["Item", "Value"],
          ["Trade name", TRADE],
          ["Manufacturer", `${MANUFACTURER}, Neckarstraße 5, 69117 Heidelberg, Germany (fictional)`],
          ["SRN", "DE-MF-000099999"],
          ["Basic UDI-DI", BUDI],
          ["Risk class", "Class III"],
          ["Classification", "Annex VIII, Rule 8"],
          ["Notified body", `Notified body ${NB} (fictional)`],
          ["EMDN", "P09120603"],
        ],
      },
      { heading: "2 Intended purpose" },
      { p: "The VertaFix cage is intended to provide mechanical support and to facilitate intervertebral body fusion in the lumbar spine of skeletally mature patients, used with supplemental posterior fixation and autograft bone." },
      { heading: "3 Indications" },
      ...INDICATIONS.map((p) => ({ p: `- ${p}` })),
      { heading: "4 Contraindications" },
      ...CONTRAINDICATIONS.map((p) => ({ p: `- ${p}` })),
      { heading: "5 Variants and UDI-DIs" },
      { table: [["Catalogue number", "Configuration", "UDI-DI"], ...VARIANTS] },
      { heading: "6 Materials in contact with the body" },
      {
        table: [
          ["Component", "Material", "Contact"],
          ["Cage body", "PEEK (polyetheretherketone), implant grade", "Implant, bone, > 30 days"],
          // Planted MDR-P10 (with ND-MD-602): tantalum is not in the biological evaluation.
          ["Radiographic markers", "Tantalum (ISO 13782)", "Implant, bone, > 30 days"],
        ],
      },
      { heading: "7 Specification" },
      { table: [["Parameter", "Value"], ["Storage", "5 °C to 30 °C"], ["Shelf life", "5 years"], ["Sterilisation", "Gamma irradiation, SAL 10⁻⁶"]] },
    ],
  },
  {
    file: "v1/02_ND-MD-102_Classification_rationale.docx",
    ...control("ND-MD-102", "2", "2026-06-15"),
    title: "Classification rationale",
    slots: ["classification_rationale"],
    blocks: [
      { heading: "1 Classification" },
      { p: "The cage is an implantable device in contact with the spinal column. It is Class III under Annex VIII, Rule 8." },
      { heading: "2 Rules considered" },
      { p: "Rules 1 to 4 concern non-invasive devices and do not apply. Rule 8 applies; no other rule gives a higher class." },
    ],
  },
  {
    file: "v1/03_ND-MD-103_Accessories_and_previous_generations.docx",
    ...control("ND-MD-103", "1", "2026-06-15"),
    title: "Accessories and previous generations",
    slots: ["accessories_generations"],
    blocks: [
      { heading: "1 Instruments used in combination" },
      { p: "Inserter, trial spacers and impactor (VertaFix instrument set, sold separately, reusable)." },
      { heading: "2 Previous generations" },
      { p: "The VertaFix cage replaces the earlier VertaFix Classic cage, which had no tantalum markers." },
    ],
  },
  {
    file: "v1/04_ND-MD-104_Design_specification.docx",
    ...control("ND-MD-104", "3", "2026-08-01"),
    title: "Design specification",
    slots: ["design"],
    blocks: [
      { heading: "1 Design inputs" },
      { p: "Compressive and shear strength above the physiological loads of the lumbar spine; footprint 26 mm × 10 mm; graft window 45 % of the footprint." },
      { heading: "2 Design outputs" },
      { p: "Drawings VF-DRW-001 to VF-DRW-004; material and marker specifications." },
    ],
  },
  {
    file: "v1/05_ND-MD-105_Manufacturing_process_description_and_sites.docx",
    ...control("ND-MD-105", "2", "2026-08-01"),
    title: "Manufacturing process description and sites",
    slots: ["manufacturing"],
    blocks: [
      { heading: "1 Process" },
      { p: "Machining of PEEK rods, marker insertion, cleaning, packaging in a double sterile barrier, gamma irradiation by a contract steriliser." },
      { heading: "2 Sites" },
      { table: [["Site", "Activity"], ["Neckar Orthopaedics GmbH, Heidelberg (fictional)", "Design, machining, cleaning, packaging, release"], ["Example Sterilisation Services, Mannheim (fictional)", "Gamma irradiation"]] },
    ],
  },
  {
    file: "v1/06_ND-MD-201_Instructions_for_use.docx",
    ...control("ND-MD-201", "D", "2026-11-01"),
    title: "Instructions for use",
    slots: ["ifu"],
    blocks: [
      { heading: "1 Device name" },
      { p: TRADE },
      { heading: "2 Intended purpose" },
      { p: "The VertaFix cage is intended to provide mechanical support and to facilitate intervertebral body fusion in the lumbar spine of skeletally mature patients, used with supplemental posterior fixation and autograft bone." },
      { heading: "3 Indications" },
      ...INDICATIONS.map((p) => ({ p: `- ${p}` })),
      { heading: "4 Contraindications" },
      ...CONTRAINDICATIONS.map((p) => ({ p: `- ${p}` })),
      { heading: "5 Intended users" },
      { p: "Orthopaedic and neurosurgeons trained in lumbar interbody fusion." },
      { heading: "6 Warnings and precautions" },
      { p: "Do not re-use: re-use may cause infection and loss of mechanical integrity. Do not use if the sterile packaging is damaged or opened; return the device to the manufacturer." },
      { p: "The device is MR Conditional: scanning is safe at 1.5 T and 3 T under the conditions in section 10." },
      { heading: "7 Sterility" },
      // Near miss MDR-NM2: the IFU method agrees with the validation (gamma).
      { p: "Supplied sterile. Sterilised by gamma irradiation. Single use only." },
      { heading: "8 Storage and shelf life" },
      { p: "Store at 5 °C to 30 °C in the original packaging, protected from direct sunlight." },
      // Planted MDR-P12: 5 years claimed; the ageing study supports 3 years.
      { p: "Shelf life: 5 years from the date of sterilisation." },
      { heading: "9 Expected lifetime" },
      { p: "The cage is intended to remain implanted for the lifetime of the patient." },
      { heading: "10 MR safety" },
      { p: "MR Conditional. Static field 1.5 T or 3 T; maximum whole-body SAR 2 W/kg for 15 minutes." },
      { heading: "11 Materials patients are exposed to" },
      { p: "PEEK (cage body, 98.6 % w/w); tantalum (markers, 1.4 % w/w)." },
      { heading: "12 Performance and clinical benefits" },
      { p: "Fusion rate at 24 months: 94.2 %. Summary of safety and clinical performance: https://ec.europa.eu/tools/eudamed (search for the Basic UDI-DI)." },
      { heading: "13 Reporting serious incidents" },
      { p: "Report any serious incident to the manufacturer and to the competent authority of your Member State." },
      { heading: "14 Manufacturer" },
      { p: `${MANUFACTURER}, Neckarstraße 5, 69117 Heidelberg, Germany (fictional)` },
      { heading: "15 Revision history" },
      { table: [["Revision", "Date of issue", "Change"], ["C", "2026-03-01", "MR conditions added"], ["D", "2026-11-01", "Indication grade I spondylolisthesis added"]] },
    ],
  },
  {
    file: "v1/07_ND-MD-202_Label_text.docx",
    ...control("ND-MD-202", "D", "2026-11-01"),
    title: "Label text (unit pouch and carton)",
    slots: ["labels"],
    blocks: [
      { heading: "1 Carton label, VF-1010" },
      {
        table: [
          ["Field", "Value"],
          ["Product name", TRADE],
          ["REF", "VF-1010"],
          ["UDI", "(01)04260000120025(17)310930(10)LOT2611"],
          ["Symbols", "MD; LOT; STERILE R; single use; do not resterilise"],
          ["Storage temperature", "5 °C to 30 °C"],
          ["Use by", "2031-09-30"],
          ["Shelf life", "5 years"],
          ["CE marking", `CE ${NB}`],
          ["Manufacturer", `${MANUFACTURER}, Heidelberg, Germany (fictional)`],
        ],
      },
      { heading: "2 Carton label, VF-1210" },
      {
        table: [
          ["Field", "Value"],
          ["Product name", TRADE],
          ["REF", "VF-1210"],
          // Planted MDR-P02: one digit off the variant table (…032).
          ["UDI", "(01)04260000120039(17)310930(10)LOT2612"],
          // Planted MDR-P11: ethylene oxide on the label; the validation is gamma.
          ["Symbols", "MD; LOT; STERILE EO; single use; do not resterilise"],
          // Planted MDR-P07: storage differs from the IFU.
          ["Storage temperature", "5 °C to 40 °C"],
          ["Use by", "2031-09-30"],
          ["Shelf life", "5 years"],
          // Planted MDR-P04: a wrong notified body number in the CE marking.
          ["CE marking", "CE 9990"],
          ["Manufacturer", `${MANUFACTURER}, Heidelberg, Germany (fictional)`],
        ],
      },
    ],
  },
  {
    file: "v1/08_ND-MD-203_Implant_card_and_patient_information.docx",
    ...control("ND-MD-203", "B", "2026-11-01"),
    title: "Implant card and patient information",
    slots: ["implant_card"],
    blocks: [
      { heading: "1 Implant card" },
      {
        table: [
          ["Field", "Value"],
          ["Device name", TRADE],
          ["Device type", "Spinal interbody fusion cage"],
          ["Model (REF)", "VF-0810, VF-1010, VF-1210 or VF-1410, from the pouch label"],
          ["Serial or lot number", "LOT (filled in at implantation)"],
          ["UDI", "(01) UDI-DI and (10) LOT, from the pouch label"],
          ["Manufacturer", `${MANUFACTURER}, Neckarstraße 5, 69117 Heidelberg, Germany (fictional)`],
          // Planted MDR-P13: no manufacturer website on the implant card (Art. 18(1)(a)).
          ["Patient name", "(filled in by the hospital)"],
          ["Implantation date", "(filled in by the hospital)"],
          ["Healthcare institution", "(filled in by the hospital)"],
        ],
      },
      { heading: "2 Information for the patient" },
      // Held-out MDR-H02: the patient information says MR Safe; the IFU says MR Conditional.
      { p: "Your implant is MR Safe: you can have MRI scans without restrictions." },
      { p: "The implant is intended to stay in your body for the rest of your life. Your surgeon will check the fusion with X-rays at 6, 12 and 24 months." },
      { p: "Materials: PEEK and small tantalum markers." },
    ],
  },
  {
    file: "v1/09_ND-MD-204_Summary_of_safety_and_clinical_performance.docx",
    ...control("ND-MD-204", "2", "2026-11-05"),
    title: "Summary of safety and clinical performance",
    slots: ["sscp"],
    blocks: [
      { heading: "1 Device identification" },
      // Planted MDR-P01: the Basic UDI-DI's last character differs.
      { table: [["Item", "Value"], ["Trade name", TRADE], ["Manufacturer", MANUFACTURER], ["SRN", "DE-MF-000099999"], ["Basic UDI-DI", "426000012VFCAGEPEEK7Y"], ["Notified body", NB]] },
      { heading: "2 Intended purpose and indications" },
      { p: "Intervertebral body fusion in the lumbar spine of skeletally mature patients." },
      ...INDICATIONS.map((p) => ({ p: `- ${p}` })),
      { heading: "3 Contraindications" },
      // Held-out MDR-H01: severe osteoporosis is left out of the SSCP.
      { p: "- Active systemic or local infection" },
      { p: "- Known allergy to PEEK or tantalum" },
      { heading: "4 Device description" },
      { p: "PEEK cage with tantalum markers, four heights; replaces the VertaFix Classic cage." },
      { heading: "5 Summary of clinical evaluation" },
      // Planted MDR-P14: fusion rate 96.5 %; the CER reports 94.2 %.
      { table: [["Outcome (24 months)", "Result"], ["Fusion rate", "96.5 %"], ["Revision rate", "2.1 %"]] },
      { heading: "6 Residual risks and undesirable effects" },
      { p: "Subsidence, migration, pseudarthrosis, infection." },
      { heading: "7 Suggested user profile" },
      { p: "Spine surgeons trained in lumbar interbody fusion." },
    ],
  },
  {
    file: "v1/10_ND-MD-301_EU_declaration_of_conformity.docx",
    ...control("ND-MD-301", "2", "2026-11-15"),
    title: "EU declaration of conformity",
    slots: ["eu_doc"],
    blocks: [
      { p: `Manufacturer: ${MANUFACTURER}, Neckarstraße 5, 69117 Heidelberg, Germany (fictional); SRN DE-MF-000099999` },
      // Held-out MDR-H05: a shortened device name.
      { p: "Product: VertaFix Interbody Cage, all variants VF-0810, VF-1010, VF-1210, VF-1410" },
      // Near miss MDR-NM1: the correct Basic UDI-DI.
      { p: `Basic UDI-DI: ${BUDI}` },
      // Planted MDR-P03: the wrong class.
      { p: "Risk class: Class IIb, Annex VIII, Rule 8" },
      { p: `Conformity assessment: Annex IX, Chapters I and III, with assessment of the technical documentation; notified body ${NB}, certificate ${CERT}.` },
      { p: "We declare under our sole responsibility that the device meets Regulation (EU) 2017/745." },
    ],
  },
  {
    file: "v1/11_ND-MD-302_Notified_body_certificate.docx",
    ...control("ND-MD-302", "1", "2025-03-01"),
    title: "EU technical documentation assessment certificate",
    slots: ["nb_certificate"],
    blocks: [
      { p: `Notified body ${NB} (fictional). Certificate ${CERT}, valid until 2030-02-28.` },
      { p: `Scope: ${TRADE}, Basic UDI-DI ${BUDI}, Class III.` },
    ],
  },
  {
    file: "v1/11b_ND-MD-303_Application_form_for_conformity_assessment.docx",
    ...control("ND-MD-303", "1", "2026-11-18"),
    title: "Application form for conformity assessment",
    slots: ["nb_application"],
    blocks: [
      { p: `Applicant: ${MANUFACTURER}. Device: ${TRADE}, Basic UDI-DI ${BUDI}, Class III.` },
      { p: `Route: Annex IX, Chapters I and III. Notified body ${NB}; existing certificate ${CERT}.` },
    ],
  },
  {
    file: "v1/12_ND-MD-401_GSPR_checklist.docx",
    ...control("ND-MD-401", "5", "2026-11-10"),
    title: "GSPR checklist",
    slots: ["gspr_checklist"],
    blocks: [
      { heading: "1 Scope" },
      { p: `General safety and performance requirements of Annex I to Regulation (EU) 2017/745 for the ${TRADE}.` },
      { heading: "2 Checklist" },
      {
        table: [
          ["GSPR", "Applies", "Method / standard", "Evidence", "Justification"],
          ["1", "Y", "ISO 14971", "ND-MD-501 §3", "—"],
          ["10.1", "Y", "ISO 10993-1", "ND-MD-602 §2", "—"],
          ["10.4.1", "Y", "ISO 10993-18", "ND-MD-602 §4", "—"],
          ["11.4", "Y", "ISO 11137-1, ISO 11607-1", "ND-MD-603 §2", "—"],
          // Planted MDR-P06: the cited revision of the ageing study is out of date (current: 2).
          ["6", "Y", "ASTM F1980", "ND-MD-604 rev 1 §3", "—"],
          // Planted MDR-P05: N/A with no justification.
          ["11.8", "N/A", "—", "—", "—"],
          ["14.6", "N/A", "—", "—", "The device has no measuring or display function."],
          ["17.2", "N/A", "—", "—", "The device contains no software."],
          ["23.4(aa)", "Y", "Article 18", "ND-MD-203 §1–2", "—"],
        ],
      },
      { heading: "3 Common specifications" },
      { p: "No common specifications apply." },
    ],
  },
  {
    file: "v1/13_ND-MD-501_Risk_management_report.docx",
    ...control("ND-MD-501", "4", "2026-10-20"),
    title: "Risk management report",
    slots: ["risk_management"],
    blocks: [
      { heading: "1 Scope" },
      { p: `Risk management report (ISO 14971:2019) for the ${TRADE}.` },
      { heading: "2 Expected lifetime" },
      { p: "Lifetime of the patient (permanent implant)." },
      { heading: "3 Benefit-risk conclusion" },
      { p: "Residual risks (subsidence, migration, pseudarthrosis, infection) are acceptable against the clinical benefit of fusion; all are disclosed in the IFU section 6." },
    ],
  },
  {
    file: "v1/14_ND-MD-601_Bench_testing_report.docx",
    ...control("ND-MD-601", "3", "2026-07-30"),
    title: "Bench testing report",
    slots: ["preclinical_testing"],
    blocks: [
      { heading: "1 Tests" },
      { table: [["Test", "Standard", "Result"], ["Static and dynamic axial compression", "ASTM F2077", "Pass"], ["Subsidence", "ASTM F2267", "Pass"], ["Expulsion", "Internal method", "Pass"]] },
    ],
  },
  {
    file: "v1/15_ND-MD-602_Biological_evaluation_report.docx",
    ...control("ND-MD-602", "2", "2026-07-15"),
    title: "Biological evaluation report",
    slots: ["biological_evaluation"],
    blocks: [
      { heading: "1 Categorisation" },
      { p: "Implant device, tissue / bone contact, permanent (> 30 days), per ISO 10993-1:2018." },
      { heading: "2 Materials evaluated" },
      // Planted MDR-P10: tantalum markers (device description §6) are not evaluated.
      { table: [["Component", "Material", "Contact", "Evaluation"], ["Cage body", "PEEK (polyetheretherketone), implant grade", "Bone, permanent", "Chemical characterisation, cytotoxicity, sensitisation, implantation, genotoxicity"]] },
      { heading: "3 Conclusion" },
      { p: "The materials evaluated are biocompatible for their intended contact." },
      { heading: "4 CMR and endocrine-disrupting substances" },
      { p: "No CMR 1A/1B or endocrine-disrupting substance above 0.1 % w/w was identified (ISO 10993-18 extractables)." },
    ],
  },
  {
    file: "v1/16_ND-MD-603_Sterilisation_and_packaging_validation.docx",
    ...control("ND-MD-603", "2", "2026-07-01"),
    title: "Sterilisation and packaging validation",
    slots: ["sterilisation_validation"],
    blocks: [
      { heading: "1 Method" },
      { p: "Gamma irradiation, VDmax25 method per ISO 11137-2; minimum dose 25 kGy; SAL 10⁻⁶." },
      { heading: "2 Sterile barrier" },
      { p: "Double Tyvek pouch, validated per ISO 11607-1 and -2." },
    ],
  },
  {
    file: "v1/17_ND-MD-604_Shelf_life_and_ageing_study_report.docx",
    ...control("ND-MD-604", "2", "2026-09-10"),
    title: "Shelf life and ageing study report",
    slots: ["shelf_life"],
    blocks: [
      { heading: "1 Method" },
      { p: "Accelerated ageing per ASTM F1980 at 55 °C, followed by seal strength, burst and dye penetration testing; real-time ageing ongoing." },
      { heading: "2 Results" },
      { p: "All samples passed after accelerated ageing equivalent to 3 years." },
      { heading: "3 Conclusion" },
      { p: "The data support a shelf life of 3 years. A 5-year claim will follow the real-time study." },
    ],
  },
  {
    file: "v1/18_ND-MD-701_Clinical_evaluation_plan.docx",
    ...control("ND-MD-701", "2", "2026-05-02"),
    title: "Clinical evaluation plan",
    slots: ["cep"],
    blocks: [
      { heading: "1 Scope" },
      { p: `Clinical evaluation plan (Annex XIV Part A) for the ${TRADE}, all variants.` },
      { heading: "2 Clinical benefits and outcome parameters" },
      { p: "Radiographic fusion at 24 months; improvement of the Oswestry Disability Index." },
    ],
  },
  {
    file: "v1/19_ND-MD-702_Clinical_evaluation_report.docx",
    ...control("ND-MD-702", "3", "2026-10-30"),
    title: "Clinical evaluation report",
    slots: ["cer"],
    blocks: [
      { heading: "1 Scope" },
      // Planted MDR-P08: VF-1410 is on the market but not covered by the CER.
      { p: `This report covers the ${TRADE} in the variants VF-0810, VF-1010 and VF-1210.` },
      { heading: "2 Indications evaluated" },
      // Planted MDR-P16: the CER does not evaluate the spondylolisthesis indication added to the IFU in revision D.
      { p: `- ${INDICATIONS[0]}` },
      { p: `- ${INDICATIONS[2]}` },
      { heading: "3 Equivalence" },
      // Planted MDR-P09: equivalence for a class III implant with no contract for access to the technical documentation (Art. 61(5)).
      { p: "Clinical data of the ExampleCage PEEK (Example Spine Inc., fictional) are used: the device is equivalent in technical, biological and clinical characteristics." },
      { heading: "4 Clinical data" },
      { p: "Pivotal study NOF-01, 212 patients, 24-month follow-up." },
      // Near miss MDR-NM3: the SSCP writes 94.2 % in the IFU; same value.
      { table: [["Outcome (24 months)", "Result"], ["Fusion rate", "94.2 %"], ["Revision rate", "2.1 %"]] },
      { heading: "5 PMCF" },
      { p: "PMCF is needed to confirm long-term subsidence rates; see the PMCF plan ND-MD-802." },
      { heading: "6 Conclusion" },
      { p: "The clinical evidence supports the safety, performance and benefit-risk of the device for the indications evaluated." },
    ],
  },
  {
    file: "v1/20_ND-MD-801_PMS_plan.docx",
    ...control("ND-MD-801", "2", "2026-06-01"),
    title: "PMS plan",
    slots: ["pms_plan"],
    blocks: [
      { heading: "1 Data sources" },
      { p: "Complaints, vigilance, registry data, literature, PMCF (ND-MD-802)." },
      { heading: "2 Reporting" },
      // Held-out MDR-H06: class III needs the PSUR at least annually (Art. 86).
      { p: "The PSUR is updated every two years." },
    ],
  },
  {
    file: "v1/21_ND-MD-802_PMCF_plan.docx",
    ...control("ND-MD-802", "2", "2026-06-01"),
    title: "PMCF plan",
    slots: ["pmcf"],
    blocks: [
      { heading: "1 Objectives" },
      { p: "Confirm the long-term subsidence and revision rates in routine use." },
      { heading: "2 Methods" },
      { p: "Prospective registry, 150 patients, 5-year follow-up." },
    ],
  },
  {
    file: "v1/22_ND-MD-803_Periodic_safety_update_report.docx",
    ...control("ND-MD-803", "1", "2026-09-30"),
    title: "Periodic safety update report",
    slots: ["pms_report_psur"],
    blocks: [
      { heading: "1 Period" },
      { p: "2025-10-01 to 2026-09-30." },
      { heading: "2 Conclusion" },
      { p: "No new risks; the benefit-risk determination is unchanged." },
    ],
  },
];

export const MDR_MOCK_SPEC: MockSpec = {
  name: "mock-mdr",
  description: `Synthetic MDR technical documentation for the ${TRADE} (class III implantable, sterile, single use). Generated by scripts/dossier/generate-mock.ts from src/lib/dossier/__fixtures__/mock-mdr/spec.ts.`,
  scope: dossierScopeSchema.parse({
    product: "md",
    manufacturerName: MANUFACTURER,
    srn: "DE-MF-000099999",
    tradeName: TRADE,
    basicUdiDis: [BUDI],
    variants: VARIANTS.map(([catalogueNumber, name, udiDi]) => ({ catalogueNumber, name, udiDi })),
    deviceClass: "III",
    classificationRule: "Annex VIII, Rule 8",
    emdnCode: "P09120603",
    flags: ["implantable", "sterile", "single_use"],
    conformityRoute: "Annex IX, Chapters I and III (QMS and technical documentation)",
    nbName: "Example Notified Body (fictional)",
    nbNumber: NB,
    certificateNumbers: [CERT],
    certificateExpiry: "2030-02-28",
    marketsEu: true,
    marketsUs: false,
  }),
  documents: DOCUMENTS,
  issues: [
    { id: "MDR-P01", checkId: "C-01", severity: "high", docNumbers: ["ND-MD-204"], requiredDocNumbers: ["ND-MD-204"], wrongValues: ["426000012VFCAGEPEEK7Y"], wrong: "The SSCP gives Basic UDI-DI …7Y; the scope, DoC and device description give …7X.", expectedFinding: "Basic UDI-DI differs in the SSCP.", correctValue: BUDI, difficulty: "easy", catalogueRefs: ["mdr:II-1.1(b)", "mdr:Art.32(2)"] },
    { id: "MDR-P02", checkId: "C-02", severity: "high", docNumbers: ["ND-MD-202", "ND-MD-101"], requiredDocNumbers: ["ND-MD-202"], wrongValues: ["04260000120039"], wrong: "The VF-1210 carton carries UDI-DI …039; the variant table gives …032.", expectedFinding: "Label UDI-DI differs from the variant table.", correctValue: "04260000120032", difficulty: "medium", catalogueRefs: ["mdr:I-23.2(h)", "mdr:II-1.1(i)"] },
    { id: "MDR-P03", checkId: "C-04", severity: "high", docNumbers: ["ND-MD-301"], requiredDocNumbers: ["ND-MD-301"], wrongValues: ["IIb"], wrong: "The DoC gives Class IIb; the device is Class III (Rule 8).", expectedFinding: "Risk class differs in the DoC.", correctValue: "Class III", difficulty: "easy", catalogueRefs: ["mdr:II-1.1(f)", "mdr:Annex VIII"] },
    { id: "MDR-P04", checkId: "C-15", severity: "high", docNumbers: ["ND-MD-202"], requiredDocNumbers: ["ND-MD-202"], wrongValues: ["9990"], wrong: "The VF-1210 label shows CE 9990; the notified body is 9999.", expectedFinding: "CE marking carries the wrong notified body number.", correctValue: "CE 9999", difficulty: "easy" },
    { id: "MDR-P05", checkId: "C-13", severity: "medium", docNumbers: ["ND-MD-401"], requiredDocNumbers: ["ND-MD-401"], wrongValues: ["11.8"], wrong: "GSPR 11.8 is N/A with no justification.", expectedFinding: "N/A GSPR row without justification.", correctValue: "A justification", difficulty: "easy", catalogueRefs: ["mdr:II-4(a)"] },
    { id: "MDR-P06", checkId: "C-14", severity: "medium", docNumbers: ["ND-MD-401"], requiredDocNumbers: ["ND-MD-401"], wrongValues: ["rev 1"], wrong: "The GSPR checklist cites ND-MD-604 rev 1; the current revision is 2.", expectedFinding: "Cited revision out of date.", correctValue: "ND-MD-604 rev 2", difficulty: "easy" },
    { id: "MDR-P07", checkId: "LBL", severity: "high", docNumbers: ["ND-MD-202", "ND-MD-201"], requiredDocNumbers: ["ND-MD-202"], wrongValues: ["5 °C to 40 °C"], wrong: "The VF-1210 carton gives storage 5 °C to 40 °C; the IFU says 5 °C to 30 °C.", expectedFinding: "Label storage differs from the IFU.", correctValue: "5 °C to 30 °C", difficulty: "easy", catalogueRefs: ["mdr:I-23.2(k)"] },
    { id: "MDR-P08", checkId: "M-02", severity: "high", docNumbers: ["ND-MD-702"], requiredDocNumbers: ["ND-MD-702"], wrongValues: ["VF-1410"], wrong: "The CER covers VF-0810, VF-1010 and VF-1210; VF-1410 is on the market (variant table, DoC).", expectedFinding: "A marketed variant is not covered by the clinical evaluation.", correctValue: "Every variant", difficulty: "medium", catalogueRefs: ["mdr:XIV-A.4"] },
    { id: "MDR-P09", checkId: "M-02", severity: "high", docNumbers: ["ND-MD-702"], requiredDocNumbers: ["ND-MD-702"], wrongValues: ["equivalent"], wrong: "The CER claims equivalence for a class III implant without a contract giving access to the equivalent device's technical documentation.", expectedFinding: "Equivalence without the Art. 61(5) contract.", correctValue: "A contract for full ongoing access", difficulty: "medium", catalogueRefs: ["mdr:Art.61(5)"] },
    { id: "MDR-P10", checkId: "M-05", severity: "high", docNumbers: ["ND-MD-602", "ND-MD-101"], requiredDocNumbers: ["ND-MD-602"], wrongValues: ["Tantalum"], wrong: "Tantalum markers are a body-contacting material in the device description but not in the biological evaluation.", expectedFinding: "Material missing from the biological evaluation.", correctValue: "PEEK and tantalum evaluated", difficulty: "medium", catalogueRefs: ["mdr:II-1.1(k)", "mdr:I-10.1"] },
    { id: "MDR-P11", checkId: "M-06", severity: "high", docNumbers: ["ND-MD-202", "ND-MD-603"], requiredDocNumbers: ["ND-MD-202"], wrongValues: ["STERILE EO"], wrong: "The VF-1210 label says STERILE EO (ethylene oxide); the validated method is gamma irradiation.", expectedFinding: "Labelled sterilisation method differs from the validation.", correctValue: "STERILE R", difficulty: "medium", catalogueRefs: ["mdr:I-23.2(l)", "mdr:II-6.2(e)"] },
    { id: "MDR-P12", checkId: "M-07", severity: "high", docNumbers: ["ND-MD-201", "ND-MD-202", "ND-MD-101", "ND-MD-604"], wrongValues: ["5 years"], wrong: "The IFU, label and device description claim a 5-year shelf life; the ageing study supports 3 years.", expectedFinding: "Shelf-life claim exceeds the ageing data.", correctValue: "3 years", difficulty: "medium", catalogueRefs: ["mdr:II-6.1(b)-stab", "mdr:I-23.2(i)"] },
    { id: "MDR-P13", checkId: "M-09", severity: "medium", docNumbers: ["ND-MD-203"], requiredDocNumbers: ["ND-MD-203"], wrongValues: ["website"], wrong: "The implant card has no manufacturer website.", expectedFinding: "Implant card misses an Art. 18(1)(a) element.", correctValue: "Manufacturer website", difficulty: "medium", catalogueRefs: ["mdr:Art.18(1)"] },
    { id: "MDR-P14", checkId: "M-04", severity: "high", docNumbers: ["ND-MD-204", "ND-MD-702"], requiredDocNumbers: ["ND-MD-204"], wrongValues: ["96.5"], wrong: "The SSCP gives a 96.5 % fusion rate; the CER and IFU give 94.2 %.", expectedFinding: "SSCP clinical result differs from the CER.", correctValue: "94.2 %", difficulty: "medium", catalogueRefs: ["mdr:Art.32(2)", "mdr:XIV-A.4"] },
    { id: "MDR-P15", checkId: "SLOT", severity: "high", docNumbers: [], wrongValues: [], wrong: "No usability engineering file.", expectedFinding: "Usability engineering file: no document.", correctValue: "IEC 62366-1 usability file", difficulty: "easy" },
    { id: "MDR-P16", checkId: "M-02", severity: "high", docNumbers: ["ND-MD-702", "ND-MD-201"], requiredDocNumbers: ["ND-MD-702"], wrongValues: ["spondylolisthesis"], wrong: "The IFU (rev D) adds degenerative spondylolisthesis up to grade I; the CER does not evaluate it.", expectedFinding: "An IFU indication is not covered by the clinical evaluation.", correctValue: "Every indication evaluated", difficulty: "medium", catalogueRefs: ["mdr:XIV-A.4", "mdr:I-23.4(b)"] },
  ],
  heldOut: [
    { id: "MDR-H01", checkId: "M-04", severity: "medium", docNumbers: ["ND-MD-204", "ND-MD-201"], requiredDocNumbers: ["ND-MD-204"], wrongValues: ["osteoporosis"], wrong: "The SSCP leaves out the severe osteoporosis contraindication of the IFU.", expectedFinding: "SSCP contraindications differ from the IFU.", correctValue: "Severe osteoporosis listed", difficulty: "hard" },
    { id: "MDR-H02", checkId: "M-09", severity: "high", docNumbers: ["ND-MD-203", "ND-MD-201"], requiredDocNumbers: ["ND-MD-203"], wrongValues: ["MR Safe"], wrong: "The patient information says MR Safe; the IFU says MR Conditional.", expectedFinding: "MR safety status differs.", correctValue: "MR Conditional", difficulty: "hard" },
    { id: "MDR-H03", checkId: "M-01", severity: "medium", docNumbers: ["ND-MD-201", "ND-MD-702"], requiredDocNumbers: ["ND-MD-201"], wrongValues: ["Oswestry"], wrong: "The CEP's outcome parameter (Oswestry Disability Index) is never reported in the CER.", expectedFinding: "A planned outcome parameter is not reported.", correctValue: "ODI results in the CER", difficulty: "hard" },
    { id: "MDR-H04", checkId: "M-06", severity: "low", docNumbers: ["ND-MD-202"], requiredDocNumbers: ["ND-MD-202"], wrongValues: ["sterile barrier"], wrong: "The label does not show the double sterile barrier symbol, though the packaging is a double pouch.", expectedFinding: "Sterile barrier symbol missing.", correctValue: "Double sterile barrier symbol", difficulty: "hard" },
    { id: "MDR-H05", checkId: "C-03", severity: "medium", docNumbers: ["ND-MD-301"], requiredDocNumbers: ["ND-MD-301"], wrongValues: ["VertaFix Interbody Cage"], wrong: "The DoC names the VertaFix Interbody Cage.", expectedFinding: "Device name differs in the DoC.", correctValue: TRADE, difficulty: "medium" },
    { id: "MDR-H06", checkId: "C-16", severity: "medium", docNumbers: ["ND-MD-801"], requiredDocNumbers: ["ND-MD-801"], wrongValues: ["every two years"], wrong: "The PMS plan updates the PSUR every two years; class III needs it at least annually (Art. 86).", expectedFinding: "PSUR frequency too low for the class.", correctValue: "At least annually", difficulty: "medium" },
  ],
  nearMisses: [
    { id: "MDR-NM1", checkIds: ["C-01"], item: "DoC Basic UDI-DI", why: "Correct value.", docNumbers: ["ND-MD-301"], tokens: [BUDI] },
    { id: "MDR-NM2", checkIds: ["M-06"], item: "IFU says gamma irradiation", why: "Agrees with the validation.", docNumbers: ["ND-MD-201"], tokens: ["gamma"] },
    { id: "MDR-NM3", checkIds: ["M-04"], item: "IFU fusion rate 94.2 %", why: "Same as the CER.", docNumbers: ["ND-MD-201"], tokens: ["94.2"] },
    { id: "MDR-NM4", checkIds: ["C-04"], item: "Classification rationale: \"Rules 1 to 4 … do not apply\"", why: "Not a class statement.", docNumbers: ["ND-MD-102"], tokens: ["Rules 1 to 4"] },
    { id: "MDR-NM5", checkIds: ["M-07"], item: "Ageing study mentions a future 5-year claim", why: "The study itself supports 3 years.", docNumbers: ["ND-MD-604"], tokens: ["5-year claim"] },
  ],
  expectedMissingSlots: ["usability"],
};
