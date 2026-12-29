import type { DocumentType } from "@/db/schema";
import {
  COMMON_EVALUATION_SYSTEM_PROMPT,
  PROMPT_VERSION,
} from "@/lib/ai/section-prompts";
import { MJ_CRITERION_DESCRIPTION_OVERRIDES } from "./mj/criterion-overrides";
import {
  MJ_EVALUATION_SYSTEM_PROMPT,
  MJ_PROMPT_VERSION,
  MJ_SECTION_PROMPT_ADDITIONS,
} from "./mj/prompts";
import { resolveCustomerId, type CustomerId } from "./resolve";

export type LogoLayout = "icon" | "wordmark";

/**
 * What chat does when a draft states a hard fact that was not on any
 * retrieved page. Every live pack blocks (placeholders + tool failure).
 * `flag` remains so older suggestion cards can still record an unsourced claim.
 */
export type UnsupportedFactPolicy = "block" | "flag";

export type CustomerBranding = {
  productName: string;
  productNameShort: string;
  documentReviewTitle: string;
  documentReviewDescription: string;
  tagline: string;
  shellTagline: string;
  logoSrc: string;
  logoWhiteSrc: string;
  /** Icon-only mark for collapsed chrome; same as `logoSrc` for square logos. */
  logoMarkSrc: string;
  logoAlt: string;
  /** `wordmark` is a wide lockup (Convergent); `icon` is a square mark. */
  logoLayout: LogoLayout;
  heroLogoSrc: string;
  heroLogoOnWhite: boolean;
  auditExportTitle: string;
  passwordResetSubject: string;
  loginHeadline: string;
  loginSubhead: string;
  loginFooter: string;
  aiAttribution: string;
};

export type CustomerPack = {
  id: CustomerId;
  enabledDocumentTypes: readonly DocumentType[];
  hiddenInvestigationSections: readonly string[];
  investigationTemplateFile: string;
  promptVersion: string;
  evaluationSystemPrompt: string;
  evaluationSectionPromptAdditions: Readonly<Record<string, string>>;
  criterionDescriptionOverrides: Readonly<Record<string, string>>;
  wordImportEnabled: boolean;
  /**
   * When true, document citations are numbered at the claim and parked at
   * the end of each section field. New edits that add a source citation keep
   * a `[n]` marker beside the claim and append `n. [filename, p. N]` under
   * Citations:. On for every pack. Generic (blank) documents also set the
   * document-type flag. Enables the Export without
   * citations DOCX option (trailing citation blocks and matching markers
   * are dropped). There is no inline `[filename, p. N]` citation style.
   */
  citationsAtEndOfSection: boolean;
  /**
   * Convergent-only. Engineers can request an Andrei expert review
   * (email + edit link). The hidden reviewer is still assigned on every pack.
   */
  expertReviewEnabled: boolean;
  /**
   * Report Analytics tab (worksheet, sixpack, measurement scatter).
   * On for every live pack.
   */
  statisticalAnalysisEnabled: boolean;
  /**
   * Primary-nav Insights dashboards (`/insights`). Demo only for now;
   * other packs hide the link and redirect the routes home.
   */
  insightsEnabled: boolean;
  /**
   * Template gallery (`/templates`) grouped into Supply Chain,
   * Design, Operations, Quality, M&A Integration, and Biocompatibility.
   * On for demo and LanceSoft. Other packs keep the create-dialog
   * document-type dropdown.
   */
  documentTemplatesEnabled: boolean;
  /**
   * Primary-nav Dossiers (`/dossiers`): the IVDR dossier gap checker
   * (docs/dossier-gap-checker-plan.md). On for demo and LanceSoft;
   * other packs hide the link and redirect / 404 the routes.
   */
  dossiersEnabled: boolean;
  /**
   * Spoken locales for composer voice dictation (Vertex Gemini, same
   * resolver as chat). MJ includes Hindi and Marathi; other packs are
   * English-only. Transcripts stay in the spoken script (Devanagari is
   * fine). The assistant still replies in English.
   */
  voiceInputLanguageCodes: readonly string[];
  /**
   * Chat apply-boundary policy for hard facts that retrieval did not
   * serve. Not a feature flag — pack identity.
   */
  unsupportedFactPolicy: UnsupportedFactPolicy;
  branding: CustomerBranding;
};

export const VOICE_INPUT_ENGLISH_CODES = ["en-US"] as const;
export const VOICE_INPUT_MJ_CODES = ["en-IN", "hi-IN", "mr-IN"] as const;

const ANDREI_BRANDING: CustomerBranding = {
  productName: "Andrei",
  productNameShort: "Andrei",
  documentReviewTitle: "Andrei — Document Review",
  documentReviewDescription:
    "AI document review and drafting for regulated quality teams",
  tagline: "Quality Documentation",
  shellTagline: "Quality Documentation",
  logoSrc: "/logo.png",
  logoWhiteSrc: "/logo-white.png",
  logoMarkSrc: "/logo.png",
  logoAlt: "Andrei logo",
  logoLayout: "icon",
  heroLogoSrc: "/logo-white.png",
  heroLogoOnWhite: false,
  auditExportTitle: "Andrei — Audit Trail Export",
  passwordResetSubject: "Reset your password — Andrei",
  loginHeadline: "Document review and drafting,\naccelerated.",
  loginSubhead:
    "Draft investigation reports with AI-assisted quality checks, streamlined manager review, and one-click DOCX export.",
  loginFooter: "Better documents. Better outcomes.",
  aiAttribution: "by Andrei",
};

const CONVERGENT_BRANDING: CustomerBranding = {
  productName: "Convergent Dental",
  productNameShort: "Convergent",
  documentReviewTitle: "Convergent Dental — Design Verification",
  documentReviewDescription:
    "AI document review and drafting for Convergent Dental design verification",
  tagline: "Solea® Design Verification",
  shellTagline: "Design Verification",
  logoSrc: "/logo-convergent.png",
  logoWhiteSrc: "/logo-convergent-white.png",
  logoMarkSrc: "/logo-convergent-mark.svg",
  logoAlt: "Convergent Dental logo",
  logoLayout: "wordmark",
  heroLogoSrc: "/logo-convergent.png",
  heroLogoOnWhite: true,
  auditExportTitle: "Convergent Dental — Audit Trail Export",
  passwordResetSubject: "Reset your password — Convergent Dental",
  loginHeadline: "Design verification,\naccelerated.",
  loginSubhead:
    "Draft Solea design verification reports with AI-assisted quality checks, streamlined manager review, and one-click DOCX export.",
  loginFooter: "Andrei Health",
  aiAttribution: "by Andrei",
};

const MJ_BRANDING: CustomerBranding = {
  productName: "M.J. Biopharm Private Limited",
  productNameShort: "M.J. Biopharm",
  documentReviewTitle: "MJ Biopharm - Investigation Report",
  documentReviewDescription:
    "Quality engineering investigation report tool for M.J. Biopharm Private Limited",
  tagline: "Drug Product · Hinjawadi",
  shellTagline: "Quality Investigations",
  logoSrc: "/logo-mj.png",
  logoWhiteSrc: "/logo-mj.png",
  logoMarkSrc: "/logo-mj.png",
  logoAlt: "MJ Biopharm logo",
  logoLayout: "icon",
  heroLogoSrc: "/logo-mj.png",
  heroLogoOnWhite: true,
  auditExportTitle: "M.J. Biopharm — Audit Trail Export",
  passwordResetSubject: "Reset your password — M.J. Biopharm",
  loginHeadline: "Investigation Reporting,\naccelerated.",
  loginSubhead:
    "Draft DMAIC deviation reports with AI-assisted quality checks, streamlined manager review, and one-click DOCX export matching SOP/DP/QA/008.",
  loginFooter: "Ref. SOP No.: SOP/DP/QA/008",
  aiAttribution: "by Andrei",
};

/** Demo pack is the default engine overlay (Andrei branding). */
export const DEMO_PACK: CustomerPack = {
  id: "demo",
  enabledDocumentTypes: [
    "investigation_report",
    "design_verification",
    "generic_document",
    "biocompatibility_assessment",
  ],
  hiddenInvestigationSections: [],
  investigationTemplateFile: "investigation-report-template.docx",
  promptVersion: PROMPT_VERSION,
  evaluationSystemPrompt: COMMON_EVALUATION_SYSTEM_PROMPT,
  evaluationSectionPromptAdditions: {},
  criterionDescriptionOverrides: {},
  wordImportEnabled: false,
  citationsAtEndOfSection: true,
  expertReviewEnabled: false,
  statisticalAnalysisEnabled: true,
  insightsEnabled: true,
  documentTemplatesEnabled: true,
  dossiersEnabled: true,
  voiceInputLanguageCodes: VOICE_INPUT_ENGLISH_CODES,
  unsupportedFactPolicy: "block",
  branding: ANDREI_BRANDING,
};

export const CONVERGENT_PROMPT_VERSION = "convergent-dv-v7";
export const MECHANICAL_PROMPT_VERSION = "convergent-mechanical-dv-v2";
export const QRA_PROMPT_VERSION = "mj-qra-sop-010-r04-v2";
export const ELR_PROMPT_VERSION = "mj-elr-sop-014-r04-v21";
export const VQ_PROMPT_VERSION = "3xper-vq-f04-v1";
export const QSR_PROMPT_VERSION = "3xper-qsr-f06-v3";
export const CVP_PROMPT_VERSION = "3xper-cvp-f08-v5";
export const FIR_PROMPT_VERSION = "mj-fir-sop-017-f01-r01-v1";
export const AMI_PROMPT_VERSION = "ami-investigation-v1";
export const LANCESOFT_PROMPT_VERSION = "lancesoft-quality-v1";
export const BIO_PROMPT_VERSION = "bio-iso10993-2025-v1";

export const CONVERGENT_PACK: CustomerPack = {
  id: "convergent",
  enabledDocumentTypes: ["design_verification", "mechanical_design_verification"],
  hiddenInvestigationSections: [],
  investigationTemplateFile: "investigation-report-template.docx",
  promptVersion: CONVERGENT_PROMPT_VERSION,
  evaluationSystemPrompt: COMMON_EVALUATION_SYSTEM_PROMPT,
  evaluationSectionPromptAdditions: {},
  criterionDescriptionOverrides: {},
  wordImportEnabled: false,
  citationsAtEndOfSection: true,
  expertReviewEnabled: true,
  statisticalAnalysisEnabled: true,
  insightsEnabled: false,
  documentTemplatesEnabled: false,
  dossiersEnabled: false,
  voiceInputLanguageCodes: VOICE_INPUT_ENGLISH_CODES,
  unsupportedFactPolicy: "block",
  branding: CONVERGENT_BRANDING,
};

export const MJ_PACK: CustomerPack = {
  id: "mj",
  enabledDocumentTypes: [
    "investigation_report",
    "failure_investigation_report",
    "quality_risk_assessment",
    "equipment_lifecycle_report",
  ],
  hiddenInvestigationSections: ["conclusion"],
  investigationTemplateFile: "mj-investigation-report-template.docx",
  promptVersion: MJ_PROMPT_VERSION,
  evaluationSystemPrompt: MJ_EVALUATION_SYSTEM_PROMPT,
  evaluationSectionPromptAdditions: MJ_SECTION_PROMPT_ADDITIONS,
  criterionDescriptionOverrides: MJ_CRITERION_DESCRIPTION_OVERRIDES,
  wordImportEnabled: true,
  citationsAtEndOfSection: true,
  expertReviewEnabled: false,
  statisticalAnalysisEnabled: true,
  insightsEnabled: false,
  documentTemplatesEnabled: false,
  dossiersEnabled: false,
  voiceInputLanguageCodes: VOICE_INPUT_MJ_CODES,
  unsupportedFactPolicy: "block",
  branding: MJ_BRANDING,
};

const XPER_BRANDING: CustomerBranding = {
  productName: "3xper Innoventure Limited",
  productNameShort: "3xper",
  documentReviewTitle: "3xper — Quality Documents",
  documentReviewDescription:
    "AI document review and drafting for 3xper Innoventure vendor qualification, equipment qualification summary, and cleaning validation protocols",
  tagline: "Empowering Innovation",
  shellTagline: "Quality Documents",
  logoSrc: "/logo-3xper.png",
  logoWhiteSrc: "/logo-3xper-white.png",
  logoMarkSrc: "/logo-3xper-mark.png",
  logoAlt: "3xper logo",
  logoLayout: "wordmark",
  heroLogoSrc: "/logo-3xper.png",
  heroLogoOnWhite: true,
  auditExportTitle: "3xper Innoventure Ltd — Audit Trail Export",
  passwordResetSubject: "Reset your password — 3xper",
  loginHeadline: "Qualification,\naccelerated.",
  loginSubhead:
    "Draft vendor qualifications, equipment qualification summaries, and cleaning validation protocols with AI-assisted review and one-click DOCX export matching the 3xper forms.",
  loginFooter: "3xper Innoventure Limited",
  aiAttribution: "by Andrei",
};

export const XPER_PACK: CustomerPack = {
  id: "3xper",
  enabledDocumentTypes: [
    "vendor_qualification",
    "qualification_summary_report",
    "cleaning_verification_protocol",
  ],
  hiddenInvestigationSections: [],
  investigationTemplateFile: "investigation-report-template.docx",
  promptVersion: VQ_PROMPT_VERSION,
  evaluationSystemPrompt: COMMON_EVALUATION_SYSTEM_PROMPT,
  evaluationSectionPromptAdditions: {},
  criterionDescriptionOverrides: {},
  wordImportEnabled: false,
  citationsAtEndOfSection: true,
  expertReviewEnabled: false,
  statisticalAnalysisEnabled: true,
  insightsEnabled: false,
  documentTemplatesEnabled: false,
  dossiersEnabled: false,
  voiceInputLanguageCodes: VOICE_INPUT_ENGLISH_CODES,
  unsupportedFactPolicy: "block",
  branding: XPER_BRANDING,
};

const AMI_BRANDING: CustomerBranding = {
  productName: "Ami Lifesciences Pvt. Ltd.",
  productNameShort: "Ami Lifesciences",
  documentReviewTitle: "Ami Lifesciences — Investigation Report",
  documentReviewDescription:
    "AI document review and drafting for Ami Lifesciences investigation reports",
  tagline: "API · Vadodara",
  shellTagline: "Quality Investigations",
  logoSrc: "/logo-ami.png",
  logoWhiteSrc: "/logo-ami-white.png",
  logoMarkSrc: "/logo-ami-mark.png",
  logoAlt: "Ami Lifesciences logo",
  logoLayout: "wordmark",
  heroLogoSrc: "/logo-ami.png",
  heroLogoOnWhite: true,
  auditExportTitle: "Ami Lifesciences — Audit Trail Export",
  passwordResetSubject: "Reset your password — Ami Lifesciences",
  loginHeadline: "Investigation Reporting,\naccelerated.",
  loginSubhead:
    "Draft DMAIC deviation reports with AI-assisted quality checks, streamlined manager review, and one-click DOCX export.",
  loginFooter: "Ami Lifesciences Pvt. Ltd.",
  aiAttribution: "by Andrei",
};

/**
 * Ami Lifesciences pilot. Investigation Report only — DMAIC Word chrome
 * cloned from MJ's SOP/DP/QA/008 form, with Ami header/footer and no
 * invented Ami SOP number. Shared investigation criteria (not MJ Emp. ID
 * / F04 overlays). Conclusion stays hidden because the MJ-based template
 * has no `{@conclusionNarrativeXml}` slot.
 */
export const AMI_PACK: CustomerPack = {
  id: "ami",
  enabledDocumentTypes: ["investigation_report"],
  hiddenInvestigationSections: ["conclusion"],
  investigationTemplateFile: "ami-investigation-report-template.docx",
  promptVersion: AMI_PROMPT_VERSION,
  evaluationSystemPrompt: COMMON_EVALUATION_SYSTEM_PROMPT,
  evaluationSectionPromptAdditions: {},
  criterionDescriptionOverrides: {},
  wordImportEnabled: true,
  citationsAtEndOfSection: true,
  expertReviewEnabled: false,
  statisticalAnalysisEnabled: true,
  insightsEnabled: false,
  documentTemplatesEnabled: false,
  dossiersEnabled: false,
  voiceInputLanguageCodes: VOICE_INPUT_ENGLISH_CODES,
  unsupportedFactPolicy: "block",
  branding: AMI_BRANDING,
};

const LANCESOFT_BRANDING: CustomerBranding = {
  productName: "LanceSoft Inc.",
  productNameShort: "LanceSoft",
  documentReviewTitle: "LanceSoft — Quality Documents",
  documentReviewDescription:
    "AI document review and drafting for LanceSoft investigation and design verification reports",
  tagline: "Medical Device · Life Sciences",
  shellTagline: "Quality Documents",
  logoSrc: "/logo-lancesoft.png",
  logoWhiteSrc: "/logo-lancesoft-white.png",
  logoMarkSrc: "/logo-lancesoft-mark.png",
  logoAlt: "LanceSoft logo",
  logoLayout: "wordmark",
  heroLogoSrc: "/logo-lancesoft.png",
  heroLogoOnWhite: true,
  auditExportTitle: "LanceSoft Inc. — Audit Trail Export",
  passwordResetSubject: "Reset your password — LanceSoft",
  loginHeadline: "Quality documentation,\naccelerated.",
  loginSubhead:
    "Draft investigation and design verification reports with AI-assisted quality checks, streamlined manager review, and one-click DOCX export.",
  loginFooter: "LanceSoft Inc.",
  aiAttribution: "by Andrei",
};

/**
 * LanceSoft medical-device / life-sciences pilot. Same document types and
 * Templates gallery as demo (investigation, DV, generic Document,
 * biocompatibility), plus Dossiers. Shared criteria, demo section shapes,
 * LanceSoft Word chrome. No customer SOP overlay. Insights stays off.
 */
export const LANCESOFT_PACK: CustomerPack = {
  id: "lancesoft",
  enabledDocumentTypes: [
    "investigation_report",
    "design_verification",
    "generic_document",
    "biocompatibility_assessment",
  ],
  hiddenInvestigationSections: [],
  investigationTemplateFile: "lancesoft-investigation-report-template.docx",
  promptVersion: LANCESOFT_PROMPT_VERSION,
  evaluationSystemPrompt: COMMON_EVALUATION_SYSTEM_PROMPT,
  evaluationSectionPromptAdditions: {},
  criterionDescriptionOverrides: {},
  wordImportEnabled: false,
  citationsAtEndOfSection: true,
  expertReviewEnabled: false,
  statisticalAnalysisEnabled: true,
  insightsEnabled: false,
  documentTemplatesEnabled: true,
  dossiersEnabled: true,
  voiceInputLanguageCodes: VOICE_INPUT_ENGLISH_CODES,
  unsupportedFactPolicy: "block",
  branding: LANCESOFT_BRANDING,
};

export function getCustomerPack(id: CustomerId = resolveCustomerId()): CustomerPack {
  switch (id) {
    case "demo":
      return DEMO_PACK;
    case "mj":
      return MJ_PACK;
    case "convergent":
      return CONVERGENT_PACK;
    case "3xper":
      return XPER_PACK;
    case "ami":
      return AMI_PACK;
    case "lancesoft":
      return LANCESOFT_PACK;
    default: {
      const exhaustive: never = id;
      return exhaustive;
    }
  }
}

export function isDocumentTypeEnabled(
  type: DocumentType,
  pack: CustomerPack = getCustomerPack()
): boolean {
  return pack.enabledDocumentTypes.includes(type);
}

export function isStatisticalAnalysisEnabled(
  pack: CustomerPack = getCustomerPack()
): boolean {
  return pack.statisticalAnalysisEnabled;
}

export function isDossiersEnabled(
  pack: CustomerPack = getCustomerPack()
): boolean {
  return pack.dossiersEnabled;
}

export function isInsightsEnabled(
  pack: CustomerPack = getCustomerPack()
): boolean {
  return pack.insightsEnabled;
}

export function isDocumentTemplatesEnabled(
  pack: CustomerPack = getCustomerPack()
): boolean {
  return pack.documentTemplatesEnabled;
}

export function voiceInputLanguageCodes(
  pack: CustomerPack = getCustomerPack()
): readonly string[] {
  return pack.voiceInputLanguageCodes;
}
