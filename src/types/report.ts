import type {
  AttachmentProcessingStatus,
  CriterionStatus,
  DocumentType,
  ReportStatus,
  SectionType,
  CommentStatus,
  CommentKind,
  InvestigationReportMetadata,
  DesignVerificationMetadata,
  ReportMetadata,
} from "@/db/schema";
import {
  QRA_DEFAULT_METADATA,
  type QraMetadata,
} from "@/lib/document-types/qra/sections";
import {
  ELR_DEFAULT_METADATA,
  type ElrMetadata,
} from "@/lib/document-types/elr/sections";
import {
  FIR_DEFAULT_METADATA,
  type FirMetadata,
} from "@/lib/document-types/fir/sections";
import {
  BIO_DEFAULT_METADATA,
  type BioMetadata,
} from "@/lib/document-types/bio/sections";

export type ReportRecord = {
  id: string;
  documentType: DocumentType;
  documentNo: string;
  date: string;
  metadata: ReportMetadata;
  status: ReportStatus;
  authorId: string;
  assignedManagerId: string | null;
  assignedManagerIds?: string[];
  createdAt: string;
  updatedAt: string;
  /** Present when a source .docx was uploaded at create time. */
  sourceDocxFilename?: string | null;
};

/** Convenience accessors for investigation_report metadata. */
export function investigationToolsUsed(report: {
  metadata: ReportMetadata;
}): {
  sixM: boolean;
  fiveWhy: boolean;
  brainstorming: boolean;
} {
  const meta = report.metadata as InvestigationReportMetadata;
  return (
    meta.toolsUsed ?? { sixM: false, fiveWhy: false, brainstorming: false }
  );
}

export function investigationOtherTools(report: {
  metadata: ReportMetadata;
}): string {
  const meta = report.metadata as InvestigationReportMetadata;
  return meta.otherTools ?? "";
}

export function isInvestigationReport(report: {
  documentType: DocumentType;
}): boolean {
  return report.documentType === "investigation_report";
}

export function isDesignVerification(report: {
  documentType: DocumentType;
}): boolean {
  return report.documentType === "design_verification";
}

export function designVerificationMetadata(report: {
  metadata: ReportMetadata;
}): DesignVerificationMetadata {
  const meta = report.metadata as Partial<DesignVerificationMetadata>;
  return {
    revision: meta.revision ?? "",
    productName: meta.productName ?? "",
  };
}

export function bioMetadata(report: { metadata: ReportMetadata }): BioMetadata {
  const meta = report.metadata as Partial<BioMetadata>;
  return {
    revision: meta.revision ?? BIO_DEFAULT_METADATA.revision,
    deviceName: meta.deviceName ?? "",
    deviceFamily: meta.deviceFamily ?? "",
    indication: meta.indication ?? "",
    regulatoryTargets:
      meta.regulatoryTargets ?? BIO_DEFAULT_METADATA.regulatoryTargets,
    evaluator: meta.evaluator ?? "",
    developmentPhase:
      meta.developmentPhase ?? BIO_DEFAULT_METADATA.developmentPhase,
  };
}

export function qraMetadata(report: { metadata: ReportMetadata }): QraMetadata {
  const meta = report.metadata as Partial<QraMetadata>;
  return {
    revision: meta.revision ?? QRA_DEFAULT_METADATA.revision,
    department: meta.department ?? "",
    title: meta.title ?? "",
    productName: meta.productName ?? "",
    sourceDocumentName: meta.sourceDocumentName ?? "",
    sourceDocumentNo: meta.sourceDocumentNo ?? "",
    idNo: meta.idNo ?? "",
    preApproval: meta.preApproval ?? "",
    postApproval: meta.postApproval ?? "",
  };
}

export function firMetadata(report: { metadata: ReportMetadata }): FirMetadata {
  const meta = report.metadata as Partial<FirMetadata>;
  return {
    unit: meta.unit ?? FIR_DEFAULT_METADATA.unit,
    dateOfNonConformance: meta.dateOfNonConformance ?? "",
    sourceDocumentNo: meta.sourceDocumentNo ?? "",
    productName: meta.productName ?? "",
    batchNo: meta.batchNo ?? "",
    equipmentId: meta.equipmentId ?? "",
    referenceSopNo: meta.referenceSopNo ?? FIR_DEFAULT_METADATA.referenceSopNo,
  };
}

export function elrMetadata(report: { metadata: ReportMetadata }): ElrMetadata {
  const meta = report.metadata as Partial<ElrMetadata>;
  return {
    equipmentName: meta.equipmentName ?? "",
    equipmentMake: meta.equipmentMake ?? "",
    equipmentModel: meta.equipmentModel ?? "",
    equipmentId: meta.equipmentId ?? "",
    systemId: meta.systemId ?? "",
    formatScope: meta.formatScope ?? "",
    location: meta.location ?? "",
    department: meta.department ?? ELR_DEFAULT_METADATA.department,
    riskClassification: meta.riskClassification ?? "",
    elrFrequency: meta.elrFrequency ?? "",
    cycleNo: meta.cycleNo ?? "",
    periodFrom: meta.periodFrom ?? "",
    periodTo: meta.periodTo ?? "",
    lastPrqNo: meta.lastPrqNo ?? "",
    lastPrqDate: meta.lastPrqDate ?? "",
    nextPrqDate: meta.nextPrqDate ?? "",
    revision: meta.revision ?? ELR_DEFAULT_METADATA.revision,
  };
}

export type ReportSectionRecord = {
  id: string;
  reportId: string;
  section: SectionType;
  content: unknown;
  updatedAt: string;
};

export type EvaluationRecord = {
  id: string;
  reportId: string;
  sectionId: string;
  section: SectionType;
  criterionKey: string;
  criterionLabel: string;
  status: CriterionStatus;
  reasoning: string;
  bypassed: boolean;
  evaluatedContentHash: string;
  updatedAt: string;
};

export type CommentRecord = {
  id: string;
  reportId: string;
  parentId: string | null;
  sectionId: string | null;
  section: SectionType | null;
  authorId: string;
  content: string;
  anchorText: string;
  contentPath: string | null;
  fromPos: number | null;
  toPos: number | null;
  status: CommentStatus;
  kind: CommentKind;
  source: string;
  externalAuthorName: string | null;
  externalAuthorInitials: string | null;
  externalCommentId: string | null;
  externalCreatedAt: string | null;
  locked: boolean;
  evaluationId: string | null;
  createdAt: string;
};

/** Client-facing attachment DTO — never includes object keys or hashes. */
export type ReportAttachmentRecord = {
  id: string;
  reportId: string;
  /** Null = top level of the report's document tree. */
  folderId: string | null;
  /** Library asset this link reuses; null on legacy rows. */
  assetId: string | null;
  filename: string;
  /** Optional user note (2–3 lines) used as AI document context. */
  description: string | null;
  mimeType: string;
  sizeBytes: number;
  pageCount: number | null;
  processingStatus: AttachmentProcessingStatus;
  processingProgress: number;
  /** 1-based page currently being extracted; null when idle. */
  processingPage: number | null;
  processingError: string | null;
  uploadedAt: string;
  deletedAt: string | null;
};

/** Folder node in a report's document tree. */
export type ReportAttachmentFolderRecord = {
  id: string;
  reportId: string;
  parentId: string | null;
  name: string;
  createdAt: string;
};

export type ReportBundle = {
  report: ReportRecord;
  sections: ReportSectionRecord[];
  evaluations: EvaluationRecord[];
  comments: CommentRecord[];
  attachments: ReportAttachmentRecord[];
  attachmentFolders: ReportAttachmentFolderRecord[];
};
