"use client";

import { type ComponentType } from "react";
import type { JSONContent } from "@tiptap/core";
import { Label } from "@/components/ui/label";
import { SectionShell } from "@/components/report/sections/section-shell";
import { TiptapSectionField } from "@/components/report/tiptap-section-field";
import {
  useGenericReportSection,
  useReportData,
  useReportSections,
} from "@/providers/report-provider";
import { useGenericSectionSave } from "@/hooks/use-generic-section-save";
import {
  BIO_SECTION_LABELS,
  type BioContactSection,
  type BioSectionKey,
} from "@/lib/document-types/bio/sections";
import {
  CONTACT_DURATION_LABELS,
  CONTACT_GROUP_LABELS,
  PRODUCT_CLASS_LABELS,
  type ContactDuration,
  type ProductContactClass,
} from "@/lib/document-types/bio/iso-matrix";
import type { ContactGroup } from "@/lib/document-types/bio/materials-catalog";
import {
  BLOOD_CONTACTING_CHECKLIST,
  NON_PATIENT_CONTACT_CHECKLIST,
  PATIENT_CONTACTING_CHECKLIST,
} from "@/lib/document-types/bio/checklists";
import { seededBepMatrix } from "@/lib/document-types/bio/sections";
import { MATERIALS_CATALOG } from "@/lib/document-types/bio/materials-catalog";
import { PFAS_STATUS_SUMMARY } from "@/lib/document-types/bio/iso-matrix";

const EMPTY_DOC: JSONContent = { type: "doc", content: [{ type: "paragraph" }] };

function label(section: BioSectionKey): string {
  return BIO_SECTION_LABELS[section];
}

const TABLE_PLACEHOLDER =
  "Use the table toolbar to add rows. Keep the header columns unchanged.";

type NarrativeContent = { narrative: JSONContent };

function NarrativeEditor({
  section,
  fieldLabel,
  placeholder,
}: {
  section: BioSectionKey;
  fieldLabel: string;
  placeholder: string;
}) {
  const { update } = useGenericReportSection<NarrativeContent>(section);
  const { status, lastSavedAt, value, flushSave } =
    useGenericSectionSave(section);
  const content = (value as NarrativeContent | undefined) ?? {
    narrative: EMPTY_DOC,
  };

  return (
    <SectionShell
      title={label(section)}
      status={status}
      lastSavedAt={lastSavedAt}
      section={section}
    >
      <TiptapSectionField
        section={section}
        contentPath="narrative"
        label={fieldLabel}
        placeholder={placeholder}
        className="grid gap-2"
        value={content.narrative}
        onChange={(doc) => update((p) => ({ ...p, narrative: doc }))}
        onFlushSave={flushSave}
      />
    </SectionShell>
  );
}

type NarrativeTableContent = { narrative: JSONContent; table: JSONContent };

function NarrativeTableEditor({
  section,
  narrativeLabel,
  narrativePlaceholder,
  tableLabel,
  callout,
}: {
  section: BioSectionKey;
  narrativeLabel: string;
  narrativePlaceholder: string;
  tableLabel: string;
  callout?: string;
}) {
  const { update } = useGenericReportSection<NarrativeTableContent>(section);
  const { status, lastSavedAt, value, flushSave } =
    useGenericSectionSave(section);
  const content = (value as NarrativeTableContent | undefined) ?? {
    narrative: EMPTY_DOC,
    table: EMPTY_DOC,
  };

  return (
    <SectionShell
      title={label(section)}
      status={status}
      lastSavedAt={lastSavedAt}
      section={section}
    >
      {callout ? (
        <p className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-950">
          {callout}
        </p>
      ) : null}
      <TiptapSectionField
        section={section}
        contentPath="narrative"
        label={narrativeLabel}
        placeholder={narrativePlaceholder}
        className="grid gap-2"
        value={content.narrative}
        onChange={(doc) => update((p) => ({ ...p, narrative: doc }))}
        onFlushSave={flushSave}
      />
      <TiptapSectionField
        section={section}
        contentPath="table"
        label={tableLabel}
        placeholder={TABLE_PLACEHOLDER}
        className="grid gap-2"
        value={content.table}
        onChange={(doc) => update((p) => ({ ...p, table: doc }))}
        onFlushSave={flushSave}
      />
    </SectionShell>
  );
}

function checklistDocForClass(
  productClass: ProductContactClass
): JSONContent {
  const items =
    productClass === "blood_contacting"
      ? BLOOD_CONTACTING_CHECKLIST
      : productClass === "patient_contacting"
        ? PATIENT_CONTACTING_CHECKLIST
        : NON_PATIENT_CONTACT_CHECKLIST;
  return {
    type: "doc",
    content: [
      {
        type: "table",
        content: [
          {
            type: "tableRow",
            content: ["ID", "Checklist item", "Status", "Evidence / notes"].map(
              (h) => ({
                type: "tableHeader",
                content: [
                  {
                    type: "paragraph",
                    content: [{ type: "text", text: h }],
                  },
                ],
              })
            ),
          },
          ...items.map((item) => ({
            type: "tableRow" as const,
            content: [item.id, item.text, "Open", ""].map((text) => ({
              type: "tableCell" as const,
              content: [
                {
                  type: "paragraph" as const,
                  content: text ? [{ type: "text" as const, text }] : [],
                },
              ],
            })),
          })),
        ],
      },
    ],
  };
}

function SelectField<T extends string>({
  id,
  labelText,
  value,
  disabled,
  options,
  onChange,
}: {
  id: string;
  labelText: string;
  value: T | "";
  disabled: boolean;
  options: ReadonlyArray<{ value: T; label: string }>;
  onChange: (next: T | "") => void;
}) {
  return (
    <div className="grid gap-1">
      <Label htmlFor={id}>{labelText}</Label>
      <select
        id={id}
        className="h-9 rounded-md border border-input bg-background px-2 text-sm"
        value={value}
        disabled={disabled}
        onChange={(e) => onChange(e.target.value as T | "")}
      >
        <option value="">Select…</option>
        {options.map((opt) => (
          <option key={opt.value} value={opt.value}>
            {opt.label}
          </option>
        ))}
      </select>
    </div>
  );
}

export function BioContactEditor() {
  const section: BioSectionKey = "bio_contact";
  const { update } = useGenericReportSection<BioContactSection>(section);
  const { status, lastSavedAt, value, flushSave } =
    useGenericSectionSave(section);
  const { readOnly } = useReportData();
  const content = (value as BioContactSection | undefined) ?? {
    contactNature: "",
    contactDuration: "",
    productClass: "",
    narrative: EMPTY_DOC,
    checklist: EMPTY_DOC,
  };

  const setNature = (contactNature: ContactGroup | "") => {
    update((prev) => ({ ...prev, contactNature }));
  };

  const setProductClass = (productClass: ProductContactClass | "") => {
    update((prev) => ({
      ...prev,
      productClass,
      checklist: productClass
        ? checklistDocForClass(productClass)
        : prev.checklist,
    }));
  };

  return (
    <SectionShell
      title={label(section)}
      status={status}
      lastSavedAt={lastSavedAt}
      section={section}
    >
      <div className="grid gap-3 sm:grid-cols-3">
        <SelectField
          id="bio-contact-nature"
          labelText="ISO 10993-1:2025 contact group"
          value={content.contactNature}
          disabled={readOnly}
          options={(
            Object.entries(CONTACT_GROUP_LABELS) as [ContactGroup, string][]
          ).map(([value, labelText]) => ({ value, label: labelText }))}
          onChange={setNature}
        />
        <SelectField
          id="bio-contact-duration"
          labelText="Duration"
          value={content.contactDuration}
          disabled={readOnly}
          options={(
            Object.entries(CONTACT_DURATION_LABELS) as [
              ContactDuration,
              string,
            ][]
          ).map(([value, labelText]) => ({ value, label: labelText }))}
          onChange={(contactDuration) =>
            update((prev) => ({ ...prev, contactDuration }))
          }
        />
        <SelectField
          id="bio-product-class"
          labelText="Product class checklist"
          value={content.productClass}
          disabled={readOnly}
          options={(
            Object.entries(PRODUCT_CLASS_LABELS) as [
              ProductContactClass,
              string,
            ][]
          ).map(([value, labelText]) => ({ value, label: labelText }))}
          onChange={setProductClass}
        />
      </div>
      <p className="text-xs text-muted-foreground">
        Changing product class refreshes the checklist table. Re-seed the BEP
        endpoint matrix when contact group changes (use catalog ●/◐/– needs).
        {content.contactNature
          ? ` Current BEP seed helper: contact=${content.contactNature}.`
          : null}
      </p>
      <TiptapSectionField
        section={section}
        contentPath="narrative"
        label="Categorization narrative"
        placeholder="Nature of contact, cumulative exposure, ISO 10993-1:2025 group, and FDA category if different. Note Attachment G for intact-skin devices in the US."
        className="grid gap-2"
        value={content.narrative}
        onChange={(doc) => update((p) => ({ ...p, narrative: doc }))}
        onFlushSave={flushSave}
      />
      <TiptapSectionField
        section={section}
        contentPath="checklist"
        label="Contact-class checklist"
        placeholder={TABLE_PLACEHOLDER}
        className="grid gap-2"
        value={content.checklist}
        onChange={(doc) => update((p) => ({ ...p, checklist: doc }))}
        onFlushSave={flushSave}
      />
    </SectionShell>
  );
}

function MaterialsCatalogPanel() {
  const red = MATERIALS_CATALOG.filter((m) => m.flag === "red");
  return (
    <div className="space-y-2 rounded-md border border-border bg-muted/30 p-3 text-sm">
      <p className="font-medium">Reference catalog flags (not the product BOM)</p>
      <p className="text-xs text-muted-foreground">{PFAS_STATUS_SUMMARY}</p>
      <ul className="list-disc space-y-1 pl-5 text-xs">
        {red.map((m) => (
          <li key={m.id}>
            <span className="font-semibold text-red-700">RED</span> {m.name} —{" "}
            {m.notes}
          </li>
        ))}
      </ul>
    </div>
  );
}

export function BioPurposeEditor() {
  return (
    <NarrativeEditor
      section="bio_purpose"
      fieldLabel="Purpose and scope"
      placeholder="Device or family, development phase (design selection), regulatory targets (US/EU), evaluator qualifications, and document control."
    />
  );
}

export function BioDeviceEditor() {
  return (
    <NarrativeEditor
      section="bio_device"
      fieldLabel="Device description"
      placeholder="Indication, anatomical site, population, single-use vs reusable, sterilization/reprocessing, shelf life, foreseeable misuse."
    />
  );
}

function BioMaterialsInner() {
  const section: BioSectionKey = "bio_materials";
  const { update } = useGenericReportSection<NarrativeTableContent>(section);
  const { status, lastSavedAt, value, flushSave } =
    useGenericSectionSave(section);
  const content = (value as NarrativeTableContent | undefined) ?? {
    narrative: EMPTY_DOC,
    table: EMPTY_DOC,
  };

  return (
    <SectionShell
      title={label(section)}
      status={status}
      lastSavedAt={lastSavedAt}
      section={section}
    >
      <MaterialsCatalogPanel />
      <TiptapSectionField
        section={section}
        contentPath="narrative"
        label="Inventory narrative"
        placeholder="BOM-to-material map notes: supplier declarations, master files, processing aids, mold release."
        className="grid gap-2"
        value={content.narrative}
        onChange={(doc) => update((p) => ({ ...p, narrative: doc }))}
        onFlushSave={flushSave}
      />
      <TiptapSectionField
        section={section}
        contentPath="table"
        label="Material and component inventory"
        placeholder={TABLE_PLACEHOLDER}
        className="grid gap-2"
        value={content.table}
        onChange={(doc) => update((p) => ({ ...p, table: doc }))}
        onFlushSave={flushSave}
      />
    </SectionShell>
  );
}

export function BioRestrictedEditor() {
  return (
    <NarrativeTableEditor
      section="bio_restricted"
      narrativeLabel="Screen narrative"
      narrativePlaceholder="Summarize CMR/ED, REACH SVHC, PFAS, latex, nano, animal-origin, and RoHS findings."
      tableLabel="Restricted-substance screen"
      callout="Run this screen at material selection, not at design freeze."
    />
  );
}

export function BioBepEditor() {
  const section: BioSectionKey = "bio_bep";
  const { update } = useGenericReportSection<NarrativeTableContent>(section);
  const { status, lastSavedAt, value, flushSave } =
    useGenericSectionSave(section);
  const { readOnly } = useReportData();
  const { sections } = useReportSections();
  const content = (value as NarrativeTableContent | undefined) ?? {
    narrative: EMPTY_DOC,
    table: EMPTY_DOC,
  };
  const contactNature =
    (sections.bio_contact as BioContactSection | undefined)?.contactNature ??
    "blood";

  return (
    <SectionShell
      title={label(section)}
      status={status}
      lastSavedAt={lastSavedAt}
      section={section}
    >
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          className="h-8 rounded-md border border-input bg-background px-3 text-xs disabled:opacity-50"
          disabled={readOnly}
          onClick={() =>
            update((prev) => ({
              ...prev,
              table: seededBepMatrix(
                contactNature === "" ? "blood" : contactNature
              ),
            }))
          }
        >
          Re-seed endpoint matrix from contact group
        </button>
        <span className="text-xs text-muted-foreground">
          Uses ISO 10993-1:2025 ●/◐/– needs for{" "}
          {contactNature || "blood (default)"}. Confirm against FDA Attachment
          A.
        </span>
      </div>
      <TiptapSectionField
        section={section}
        contentPath="narrative"
        label="BEP narrative"
        placeholder="Gap analysis and mapping to FDA Attachment A for US filings."
        className="grid gap-2"
        value={content.narrative}
        onChange={(doc) => update((p) => ({ ...p, narrative: doc }))}
        onFlushSave={flushSave}
      />
      <TiptapSectionField
        section={section}
        contentPath="table"
        label="Endpoint matrix"
        placeholder={TABLE_PLACEHOLDER}
        className="grid gap-2"
        value={content.table}
        onChange={(doc) => update((p) => ({ ...p, table: doc }))}
        onFlushSave={flushSave}
      />
    </SectionShell>
  );
}

export function BioEquivalenceEditor() {
  return (
    <NarrativeEditor
      section="bio_equivalence"
      fieldLabel="Existing data and equivalence"
      placeholder="Prior clinical use, predicate or equivalent materials, same-process/sterilization arguments, supplier data."
    />
  );
}

export function BioChemistryEditor() {
  return (
    <NarrativeEditor
      section="bio_chemistry"
      fieldLabel="Chemical characterization plan"
      placeholder="ISO 10993-18 extraction design, ISO 10993-12 sample prep, AET, exhaustive extraction where needed."
    />
  );
}

export function BioToxEditor() {
  return (
    <NarrativeEditor
      section="bio_tox"
      fieldLabel="Toxicological risk assessment"
      placeholder="ISO 10993-17 allowable limits, TTC and margins of safety, cohort-of-concern substances."
    />
  );
}

export function BioCandidatesEditor() {
  return (
    <NarrativeTableEditor
      section="bio_candidates"
      narrativeLabel="Selection narrative"
      narrativePlaceholder="Explain the preferred candidate for this lifecycle. PFAS can eliminate a candidate even when biocompatibility data are clean."
      tableLabel="Candidate comparison matrix"
      callout="Core design-selection section — score regulatory durability (PFAS / CMR-ED) alongside biology, extractables, supply, manufacturability, and cost."
    />
  );
}

export function BioTestingEditor() {
  return (
    <NarrativeTableEditor
      section="bio_testing"
      narrativeLabel="Testing narrative"
      narrativePlaceholder="Tests run or planned, GLP status, test-article preparation."
      tableLabel="Testing summary"
    />
  );
}

export function BioLifecycleEditor() {
  return (
    <NarrativeEditor
      section="bio_lifecycle"
      fieldLabel="Lifecycle effects"
      placeholder="Sterilization, reprocessing, aging and packaging effects; degradation for absorbable or corroding materials."
    />
  );
}

export function BioResidualRiskEditor() {
  return (
    <NarrativeEditor
      section="bio_residual_risk"
      fieldLabel="Residual risk and benefit-risk"
      placeholder="Link to the ISO 14971 file. Include GSPR 10.4 justification for any CMR/ED present above 0.1% w/w."
    />
  );
}

export function BioConclusionsEditor() {
  return (
    <NarrativeEditor
      section="bio_conclusions"
      fieldLabel="Conclusions"
      placeholder="Selected design recommendation and change triggers (material, supplier, process, or sterilization change)."
    />
  );
}

export function BioAppendicesEditor() {
  return (
    <NarrativeEditor
      section="bio_appendices"
      fieldLabel="Appendices and references"
      placeholder="Data tables, standards references (do not paste licensed ISO text), evaluator CV."
    />
  );
}

export const BIO_SECTION_EDITORS: Record<string, ComponentType> = {
  bio_purpose: BioPurposeEditor,
  bio_device: BioDeviceEditor,
  bio_contact: BioContactEditor,
  bio_materials: BioMaterialsInner,
  bio_restricted: BioRestrictedEditor,
  bio_bep: BioBepEditor,
  bio_equivalence: BioEquivalenceEditor,
  bio_chemistry: BioChemistryEditor,
  bio_tox: BioToxEditor,
  bio_candidates: BioCandidatesEditor,
  bio_testing: BioTestingEditor,
  bio_lifecycle: BioLifecycleEditor,
  bio_residual_risk: BioResidualRiskEditor,
  bio_conclusions: BioConclusionsEditor,
  bio_appendices: BioAppendicesEditor,
};
