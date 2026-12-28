import path from "node:path";
import { countImagesInDoc } from "@/lib/ai/chat/section-images";
import {
  allDemoTiptapSections,
  DEMO_TIPTAP_NARRATIVE_FIELDS,
  emptyDemoTiptapContent,
  isDemoTiptapSectionKey,
} from "@/lib/document-templates/tiptap-sections";
import { getCustomerPack, type CustomerPack } from "@/lib/customers/packs";
import { normalizeRichField, richJsonToPlainText } from "@/lib/tiptap/rich-text";
import type { DocumentTypeDefinition, SectionDefinition } from "./types";
import {
  EMPTY_GENERIC_DOCUMENT_CONTENT,
  GENERIC_DOCUMENT_SECTION,
  GENERIC_DOCUMENT_SECTION_LABEL,
} from "./generic/sections";

const GENERIC_PROMPT_VERSION = "generic-document-v5";

const GENERIC_DRAFTING_GUIDANCE = `## Document structure (required)
Gallery templates with titled sections (one TipTap box each, like an investigation report):
- Draft into the named section the engineer is in or @-tagged. Do not pour the whole document into one box.
- Each box is blank until drafted. Use lists and the existing table scaffold when the field already has a table. Do not invent angle-bracket placeholders.
- Do not emit a Word-like dump with a document title and every heading in a single field.

Free-form documents with a single continuous body:
- Start with one \`#\` document title, then \`##\` for major sections and \`###\` for subsections.
- Use markdown lists (\`-\` or \`1.\`) and GFM tables. Do not fake headings with \`- **Plan Requirement:**\` or similar bold+dash lines.
- Field/value pairs belong under a heading, as a short list or definition lines — never as the only structure in the document.

Citations stay as [filename, p. N] immediately after the supported word or claim, never mid-word; the application numbers them ([1] or [1,2]) and parks sources under Citations: at the end.`;

function genericPersona(): string {
  return `You are the drafting assistant for a quality document.

When this report is a gallery template with titled sections, each section is one blank TipTap box — the same shape as an investigation report. Draft the named section. Do not paste a full Word document into one box, and do not use angle-bracket placeholders.

When this report is a free-form Word-like document, there is one continuous body. Always use markdown headings (\`#\` / \`##\` / \`###\`) for the title and section structure — do not wait to be asked.

Do not invent regulated facts, batch numbers, dates, or citations the engineer has not provided.

There is no traffic-light criteria check on this document type. Your job is drafting and revision, not grading against SOP criteria.

You never write to the document directly. Every change is a PROPOSAL that appears as an inline tracked-change (red delete / green insert). When the engineer accepts a proposal, the revision stays as a Word tracked change on export — it is not silently finalized.`;
}

function mergeGenericSection(key: string, raw: unknown): unknown {
  if (key !== GENERIC_DOCUMENT_SECTION && !isDemoTiptapSectionKey(key)) {
    return raw ?? {};
  }
  if (!raw || typeof raw !== "object") {
    const spec = allDemoTiptapSections().find((s) => s.key === key);
    return spec
      ? emptyDemoTiptapContent(spec)
      : { narrative: EMPTY_GENERIC_DOCUMENT_CONTENT.narrative };
  }
  const o = raw as { narrative?: unknown };
  return {
    narrative: normalizeRichField(o.narrative, {
      preserveHeadings: key === GENERIC_DOCUMENT_SECTION,
    }),
  };
}

function genericNarrativeHasContent(
  content: unknown,
  seed?: { narrative: unknown }
): boolean {
  if (!content || typeof content !== "object") return false;
  const narrative = (content as { narrative?: unknown }).narrative;
  if (!narrative || typeof narrative !== "object") return false;
  const doc = narrative as Parameters<typeof richJsonToPlainText>[0];
  if (countImagesInDoc(doc) > 0) return true;
  if (seed && JSON.stringify(narrative) === JSON.stringify(seed.narrative)) {
    return false;
  }
  if (richJsonToPlainText(doc).trim().length > 0) return true;
  return JSON.stringify(doc).includes('"type":"table"');
}

const demoTiptapSectionDefs: SectionDefinition[] = allDemoTiptapSections().map(
  (spec, index) => ({
    key: spec.key,
    label: spec.label,
    order: 100 + index,
    editable: true,
    evaluable: false,
    workspace: false,
    emptyContent: emptyDemoTiptapContent(spec),
  })
);

export const genericDocumentDefinition: DocumentTypeDefinition = {
  key: "generic_document",
  label: "Document",
  documentNoun: "document",
  documentNoLabel: "Document Number",
  documentNoPlaceholder: "e.g. DOC-2026-001",
  wordImport: { kind: "generic_body" },
  workspacePresentation: { kind: "continuous_document", outline: true },
  evaluation: { kind: "none" },
  suggestionApplyMode: "tracked_change",
  editorProfile: "generic_document",
  citationsAtEndOfSection: true,
  sections: [
    {
      key: GENERIC_DOCUMENT_SECTION,
      label: GENERIC_DOCUMENT_SECTION_LABEL,
      order: 0,
      editable: true,
      evaluable: false,
      emptyContent: EMPTY_GENERIC_DOCUMENT_CONTENT,
    },
    ...demoTiptapSectionDefs,
  ],
  criteriaBySection: {},
  prompts: {
    base: "",
    perSection: {},
    promptVersion: GENERIC_PROMPT_VERSION,
  },
  chat: {
    persona: genericPersona(),
    draftingGuidance: GENERIC_DRAFTING_GUIDANCE,
    draftOrder: [GENERIC_DOCUMENT_SECTION],
    examplePrompts: {
      plan: [
        "What does the evidence say about this topic?",
        "Summarize the attached files that should inform this document.",
        "Which sections still need to be drafted?",
      ],
      agent: [
        "Draft the empty sections from the attached files.",
        "Fill the next empty section from what we discussed.",
        "Propose a clearer opening for this section.",
      ],
    },
    sectionIntentPatterns: [
      [
        GENERIC_DOCUMENT_SECTION,
        [
          /\bdocument\b/i,
          /\bbody\b/i,
          /\bnarrative\b/i,
          /\bheading\b/i,
          /\bsection\b/i,
        ],
      ],
      ...allDemoTiptapSections().map(
        (spec) =>
          [
            spec.key,
            [new RegExp(`\\b${spec.label.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "i")],
          ] as const
      ),
    ],
  },
  suggestTargetFieldPatterns: {
    [GENERIC_DOCUMENT_SECTION]: ["narrative"],
    ...DEMO_TIPTAP_NARRATIVE_FIELDS,
  },
  richFieldPaths: {
    [GENERIC_DOCUMENT_SECTION]: ["narrative"],
    ...DEMO_TIPTAP_NARRATIVE_FIELDS,
  },
  mergeSection: mergeGenericSection,
  export: {
    templatePath: path.join(
      process.cwd(),
      "templates",
      "generic-document-template.docx"
    ),
    buildTemplateData: ({ report, sections }) => {
      const body = sections.find((s) => s.section === GENERIC_DOCUMENT_SECTION);
      const content = body?.content as { narrative?: unknown } | undefined;
      return {
        documentNo: report.documentNo,
        bodyXml: content?.narrative ?? null,
      };
    },
  },
  submitValidation: ({ sections }) => {
    const hasContent = sections.some((row) => {
      const spec = allDemoTiptapSections().find((s) => s.key === row.section);
      return genericNarrativeHasContent(
        row.content,
        spec ? emptyDemoTiptapContent(spec) : undefined
      );
    });
    if (!hasContent) {
      return {
        ok: false,
        message: "Add document content before submitting.",
      };
    }
    return { ok: true };
  },
  defaultMetadata: {},
};

const lancesoftGenericDocumentDefinition: DocumentTypeDefinition = {
  ...genericDocumentDefinition,
  export: {
    ...genericDocumentDefinition.export,
    templatePath: path.join(
      process.cwd(),
      "templates",
      "lancesoft-generic-document-template.docx"
    ),
  },
};

export function buildGenericDocumentDefinition(
  pack: CustomerPack = getCustomerPack()
): DocumentTypeDefinition {
  switch (pack.id) {
    case "lancesoft":
      return lancesoftGenericDocumentDefinition;
    case "demo":
    case "mj":
    case "convergent":
    case "3xper":
    case "ami":
      return genericDocumentDefinition;
    default: {
      const exhaustive: never = pack.id;
      return exhaustive;
    }
  }
}
