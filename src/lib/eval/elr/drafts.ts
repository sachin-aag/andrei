/**
 * Pull suggestion drafts out of assistant `chat_messages.parts` and comment
 * payloads. Folding means several turns can touch one suggestionId — the
 * producer is the latest assistant turn whose output still carries that id
 * (see `producer.ts`).
 */

import { parseAiFixCommentContent } from "@/lib/ai/suggestion-gating";
import type { TableOperation } from "@/lib/suggestions/table-operation";
import type { ElrDraftKind, ElrExtractedDraft } from "./types";

const DRAFT_TOOL_TYPES = new Set([
  "tool-edit_table",
  "tool-draft_field",
  "tool-propose_edit",
  "tool-draft_identity",
  "tool-insert_image",
  "tool-annotate_image",
  "tool-draft_rtm_table",
]);

const DRAFT_STATUSES = new Set(["proposed", "drafted"]);

type ToolOutput = {
  status?: unknown;
  suggestionId?: unknown;
  section?: unknown;
  targetField?: unknown;
  summary?: unknown;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function toolNameFromPartType(type: string): string {
  return type.startsWith("tool-") ? type.slice("tool-".length) : type;
}

function draftKindForTool(
  toolName: string,
  targetField: string
): ElrDraftKind {
  if (toolName === "draft_identity") return "identity";
  if (toolName === "edit_table" || toolName === "draft_rtm_table") return "table";
  if (targetField === "table") return "table";
  return "narrative";
}

export function extractSuggestionIdFromToolOutput(
  output: unknown
): string | null {
  if (!isRecord(output)) return null;
  if (typeof output.suggestionId !== "string" || !output.suggestionId.trim()) {
    return null;
  }
  return output.suggestionId.trim();
}

export function extractDraftsFromChatParts(
  parts: unknown
): ElrExtractedDraft[] {
  if (!Array.isArray(parts)) return [];
  const drafts: ElrExtractedDraft[] = [];
  const seen = new Set<string>();
  for (const part of parts) {
    if (!isRecord(part) || typeof part.type !== "string") continue;
    if (!DRAFT_TOOL_TYPES.has(part.type)) continue;
    if (part.state !== "output-available") continue;
    const output = part.output as ToolOutput | undefined;
    if (!isRecord(output)) continue;
    if (typeof output.status !== "string" || !DRAFT_STATUSES.has(output.status)) {
      continue;
    }
    const suggestionId = extractSuggestionIdFromToolOutput(output);
    if (!suggestionId || seen.has(suggestionId)) continue;
    const section = typeof output.section === "string" ? output.section : "";
    const targetField =
      typeof output.targetField === "string" ? output.targetField : "";
    const summary = typeof output.summary === "string" ? output.summary : undefined;
    const toolName = toolNameFromPartType(part.type);
    seen.add(suggestionId);
    drafts.push({
      suggestionId,
      section,
      targetField,
      kind: draftKindForTool(toolName, targetField),
      text: summary ?? "",
      summary,
    });
  }
  return drafts;
}

function stringifyTableOperation(op: TableOperation | undefined): string {
  if (!op) return "";
  switch (op.kind) {
    case "edit_cells":
      return op.cells
        .map((cell) => cell.insertText)
        .filter((text) => text.trim().length > 0)
        .join("\n");
    case "insert_rows":
      return op.rows.map((row) => row.join(" | ")).join("\n");
    case "create_table":
      return [...op.headers, ...(op.rows ?? []).map((row) => row.join(" | "))].join(
        "\n"
      );
    case "insert_column":
      return [op.header, ...(op.values ?? [])].join("\n");
    case "delete_rows":
    case "delete_table":
    case "delete_column":
      return "";
    default: {
      const _never: never = op;
      return _never;
    }
  }
}

export function draftTextFromCommentContent(content: string): string {
  const payload = parseAiFixCommentContent(content);
  const chunks = [
    payload.insertText,
    stringifyTableOperation(payload.tableOperation),
    payload.second?.insertText ?? "",
    payload.identityOperation
      ? payload.identityOperation.fields
          .map((field) => `${field.key}: ${field.value}`)
          .join("\n")
      : "",
  ];
  return chunks.filter((chunk) => chunk.trim().length > 0).join("\n").trim();
}

export function isHeavyEdit(draftText: string, currentFieldText: string): boolean {
  const draft = collapseWs(draftText);
  const current = collapseWs(currentFieldText);
  if (draft.length < 8 || current.length === 0) return false;
  if (current.includes(draft)) return false;
  return true;
}

/**
 * Post-accept (and whole-field intent) edit: the live field no longer matches
 * the applied baseline. Unlike `isHeavyEdit`, an append counts — after Apply
 * the draft is already a substring of the field.
 */
export function isEditedAfterApply(
  baselineText: string,
  currentFieldText: string
): boolean {
  const baseline = collapseWs(baselineText);
  const current = collapseWs(currentFieldText);
  if (baseline.length < 8 || current.length === 0) return false;
  return current !== baseline;
}

function collapseWs(value: string): string {
  return value.replace(/\s+/g, " ").trim();
}

export function sampleById(id: string, rate: number): boolean {
  if (rate <= 0) return false;
  if (rate >= 1) return true;
  let hash = 2166136261;
  for (let i = 0; i < id.length; i++) {
    hash ^= id.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const unit = (hash >>> 0) / 0xffffffff;
  return unit < rate;
}
