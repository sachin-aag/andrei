"use client";

import type { ComponentType } from "react";
import type { JSONContent } from "@tiptap/core";
import { SectionShell } from "@/components/report/sections/section-shell";
import { TiptapSectionField } from "@/components/report/tiptap-section-field";
import { useGenericReportSection } from "@/providers/report-provider";
import { useGenericSectionSave } from "@/hooks/use-generic-section-save";
import {
  allDemoTiptapSections,
  demoTiptapSectionByKey,
  emptyDemoTiptapContent,
} from "@/lib/document-templates/tiptap-sections";

type NarrativeContent = { narrative: JSONContent };

function GenericTemplateSectionEditor({ section }: { section: string }) {
  const spec = demoTiptapSectionByKey(section);
  const { update } = useGenericReportSection<NarrativeContent>(section);
  const { status, lastSavedAt, value, flushSave } = useGenericSectionSave(section);
  const content =
    (value as NarrativeContent | undefined) ??
    (spec ? emptyDemoTiptapContent(spec) : { narrative: { type: "doc", content: [] } });

  return (
    <SectionShell
      title={spec?.label ?? section}
      description={spec?.description}
      status={status}
      lastSavedAt={lastSavedAt}
      section={section}
    >
      <TiptapSectionField
        section={section}
        contentPath="narrative"
        label="Content"
        placeholder={spec?.placeholder ?? "Write this section…"}
        className="grid gap-2"
        headings={false}
        value={content.narrative}
        onChange={(doc) => update(() => ({ narrative: doc }))}
        onFlushSave={flushSave}
      />
    </SectionShell>
  );
}

function makeEditor(section: string): ComponentType {
  function Editor() {
    return <GenericTemplateSectionEditor section={section} />;
  }
  Editor.displayName = `GenericTemplateEditor_${section}`;
  return Editor;
}

export const GENERIC_TEMPLATE_SECTION_EDITORS: Record<string, ComponentType> =
  Object.fromEntries(
    allDemoTiptapSections().map((spec) => [spec.key, makeEditor(spec.key)])
  );
