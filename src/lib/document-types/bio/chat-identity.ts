import { sanitizePromptMetadata } from "@/lib/ai/chat/prompt-metadata";
import type { ChatIdentityField } from "@/lib/document-types/types";

function metaString(
  metadata: Record<string, unknown> | null | undefined,
  key: string
): string {
  if (!metadata || typeof metadata !== "object") return "";
  const value = metadata[key];
  return typeof value === "string" ? value : "";
}

const UNSET_NOTE =
  "(unset) — search attachments and call draft_identity";

export const BIO_IDENTITY_LABEL = "Header identity";

export const BIO_IDENTITY_FIELDS: readonly ChatIdentityField[] = [
  {
    key: "documentNo",
    label: "BA Number",
    storage: "documentNo",
    required: true,
  },
  {
    key: "date",
    label: "Date",
    storage: "date",
  },
  {
    key: "deviceName",
    label: "Device name",
    storage: "metadata",
    metadataKey: "deviceName",
    required: true,
  },
  {
    key: "deviceFamily",
    label: "Device family",
    storage: "metadata",
    metadataKey: "deviceFamily",
  },
  {
    key: "indication",
    label: "Indication",
    storage: "metadata",
    metadataKey: "indication",
  },
  {
    key: "regulatoryTargets",
    label: "Regulatory targets",
    storage: "metadata",
    metadataKey: "regulatoryTargets",
  },
  {
    key: "developmentPhase",
    label: "Development phase",
    storage: "metadata",
    metadataKey: "developmentPhase",
  },
  {
    key: "evaluator",
    label: "Evaluator",
    storage: "metadata",
    metadataKey: "evaluator",
  },
  {
    key: "revision",
    label: "Revision",
    storage: "metadata",
    metadataKey: "revision",
  },
];

export function bioChatContextIdentity(
  metadata: Record<string, unknown> | null | undefined
): readonly string[] {
  const line = (label: string, key: string) => {
    const raw = metaString(metadata, key);
    const value = sanitizePromptMetadata(raw, 160);
    return `${label}: ${value || UNSET_NOTE}`;
  };
  return [
    line("device name", "deviceName"),
    line("device family", "deviceFamily"),
    line("indication", "indication"),
    line("regulatory targets", "regulatoryTargets"),
    line("development phase", "developmentPhase"),
    line("evaluator", "evaluator"),
    `revision: ${sanitizePromptMetadata(metaString(metadata, "revision"), 20) || "R00"}`,
    "This is a design-selection biocompatibility / toxicology assessment (ISO 10993-1:2025), not a final compliance report. Fill header identity with draft_identity. Never invent licensed ISO table values — cite Attachment A / Annex mapping when waiving endpoints.",
  ];
}
