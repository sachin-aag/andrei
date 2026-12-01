/**
 * Maps a Catalogue v1 "Dossier slot / expected document" cell (free text,
 * 177 distinct values) onto Module 2 slot keys. Rules run in order and
 * every match is kept (a row like "PER (with SVR, APR, CPR)" fills several
 * slots). `catalogue-slot-map.test.ts` asserts every catalogue row maps.
 */

type SlotRule = { slot: string; pattern: RegExp };

const RULES: readonly SlotRule[] = [
  { slot: "dossier_index", pattern: /dossier index|table of contents/i },
  { slot: "nb_application", pattern: /nb application|application dossier|nb application add-ons/i },
  { slot: "nb_certificate", pattern: /nb certificate/i },
  { slot: "nb_findings", pattern: /nb findings|deficiency list/i },
  { slot: "fda_ai_letter", pattern: /fda ai/i },
  { slot: "udi_register", pattern: /udi|variant\/configuration|device identification table/i },
  { slot: "intended_purpose", pattern: /\bIP\b|intended purpose|intended user|cdx consultation/i },
  { slot: "classification_rationale", pattern: /classification rationale|qualification rationale/i },
  {
    slot: "accessories_generations",
    pattern: /accessor|previous generation|similar devices|combination list|compatible instruments|dedicated assays/i,
  },
  {
    slot: "device_description",
    pattern: /device description|\bDD\b|system overview|system architecture|principle of operation/i,
  },
  {
    slot: "labels",
    pattern: /label|symbol inventory|clp classification|units of measure|sterile packaging/i,
  },
  {
    slot: "ifu",
    pattern: /\bIFU\b|instructions for use|eifu|service manual|readability|distribution\/ifu|minimum system requirements/i,
  },
  { slot: "eu_doc", pattern: /\bEU DoC\b|declaration of conformity/i },
  { slot: "ssp", pattern: /\bSSP\b/ },
  {
    slot: "design",
    pattern: /design|critical ingredient|component list|bill of materials|algorithm|built-in control|materials compatibility|chemical compatibility|contaminants|cmr \/ endocrine|safety data sheet|batch identification|connector|guarding|poka-yoke|mis-assembly|specimen identification|measurement accuracy|infection-control|ingress|fire\/explosion|mechanical|noise|vibration|surface temperature|single-fault|power-state|radiation control|interoperability|disposal assessment/i,
  },
  {
    slot: "manufacturing",
    pattern: /manufacturing|site list|cleanroom|environmental control|packaging specification/i,
  },
  { slot: "gspr_checklist", pattern: /gspr checklist|cs compliance matrix|standards list/i },
  {
    slot: "risk_management",
    pattern: /risk|benefit-risk|\bBRA\b|hazard analysis|fmea|\bRMR\b|\bRMF\b/i,
  },
  {
    slot: "analytical_performance",
    pattern: /analytical|\bAPR\b|\bLoD\b|precision study|interference|cross-reactivity|trueness|method comparison|cut-off|measuring range|linearity|metrological traceability|traceability and value assignment|claims table/i,
  },
  { slot: "stability", pattern: /stability|shelf-life|lifetime claim|transport and storage/i },
  {
    slot: "special_verification",
    pattern: /software|steril|biological material|viral\/tse|combination (verification|compatibility)|emc|electrical safety|usability|human factors|radiation safety|mobile platform|cybersecurity|lay-user|near-patient environment|display\/readout|maintenance\/calibration|package integrity|sterile barrier/i,
  },
  { slot: "pep", pattern: /performance evaluation plan/i },
  { slot: "scientific_validity", pattern: /scientific validity|\bSVR\b/i },
  { slot: "clinical_performance", pattern: /clinical performance|\bCPR\b|\bCPSP\b|study report\(s\), ethics/i },
  { slot: "per", pattern: /\bPER\b/ },
  { slot: "pms_plan", pattern: /pms plan/i },
  { slot: "pmpf", pattern: /pmpf/i },
  { slot: "pms_report_psur", pattern: /pms report|psur/i },
  { slot: "qms_not_td", pattern: /qms procedures|update procedure|rmf change record|lifecycle records|development plan/i },
];

export function slotsForCatalogueText(text: string): string[] {
  const slots: string[] = [];
  for (const rule of RULES) {
    if (rule.pattern.test(text) && !slots.includes(rule.slot)) {
      slots.push(rule.slot);
    }
  }
  return slots;
}
