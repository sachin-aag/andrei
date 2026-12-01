"use client";

import { cloneElement, isValidElement, useId, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { CheckCircle2, Loader2, Plus, Sparkles, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";
import {
  DEVICE_FLAG_LABELS,
  DEVICE_FLAGS,
  IVDR_CLASSES,
  type DeviceFlag,
} from "@/lib/dossier/catalogue/scope-flags";
import {
  DOSSIER_SLOTS,
  SLOT_GROUP_LABELS,
  slotApplicability,
  slotLabelForScope,
} from "@/lib/dossier/catalogue/slots";
import { dossierHref } from "@/lib/dossier/dto";
import {
  applicabilityScopeOf,
  CONFORMITY_ROUTES,
  DOSSIER_PURPOSE_LABELS,
  DOSSIER_PURPOSES,
  LEGACY_DEADLINES,
  LEGACY_STATUSES,
  missingRequiredScopeFields,
  samplingCodeHint,
  type DossierScope,
  type DossierVariant,
} from "@/lib/dossier/scope";
import type { ScopeCandidateField, ScopeSuggestions } from "@/lib/dossier/scope-extract";

type Hint = { source: string; alternatives: { value: string; filename: string }[] };
type Hints = Partial<Record<keyof DossierScope, Hint>>;

const SUGGESTION_TARGET: Record<ScopeCandidateField, keyof DossierScope> = {
  manufacturerName: "manufacturerName",
  srn: "srn",
  tradeName: "tradeName",
  basicUdiDi: "basicUdiDis",
  deviceClass: "deviceClass",
  classificationRule: "classificationRule",
  nbName: "nbName",
  nbNumber: "nbNumber",
  certificateNumber: "certificateNumbers",
  conformityRoute: "conformityRoute",
};

const splitList = (value: string) =>
  value
    .split(/[\n,;]/)
    .map((item) => item.trim())
    .filter(Boolean);

function isEmpty(value: unknown): boolean {
  return value == null || value === "" || (Array.isArray(value) && value.length === 0);
}

const selectClass =
  "h-9 w-full rounded-md border border-[var(--border)] bg-[var(--background)] px-3 text-sm focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--ring)] disabled:opacity-60";

export function DossierScopeForm({
  dossierId,
  canEdit,
  initialScope,
  initialConfirmedAt,
  fileCount,
}: {
  dossierId: string;
  canEdit: boolean;
  initialScope: DossierScope;
  initialConfirmedAt: string | null;
  fileCount: number;
}) {
  const router = useRouter();
  const [scope, setScope] = useState(initialScope);
  const [confirmedAt, setConfirmedAt] = useState(initialConfirmedAt);
  const [hints, setHints] = useState<Hints>({});
  const [saving, setSaving] = useState<"draft" | "confirm" | null>(null);
  const [prefilling, setPrefilling] = useState(false);
  const [dirty, setDirty] = useState(false);
  const disabled = !canEdit;

  function update<K extends keyof DossierScope>(key: K, value: DossierScope[K]) {
    setScope((current) => ({ ...current, [key]: value }));
    setDirty(true);
  }

  const applicability = useMemo(() => applicabilityScopeOf(scope), [scope]);
  const slotsByState = useMemo(() => {
    const required = DOSSIER_SLOTS.filter((slot) => slotApplicability(slot, applicability) === "required");
    const notApplicable = DOSSIER_SLOTS.filter((slot) => slotApplicability(slot, applicability) === "not_applicable");
    return { required, notApplicable };
  }, [applicability]);
  const missing = missingRequiredScopeFields(scope);

  async function save(confirm: boolean) {
    setSaving(confirm ? "confirm" : "draft");
    try {
      const response = await fetch(`/api/dossiers/${dossierId}/scope`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ scope, confirm }),
      });
      const data = (await response.json().catch(() => ({}))) as {
        error?: string;
        confirmedAt?: string | null;
        scope?: DossierScope;
      };
      if (!response.ok) throw new Error(data.error ?? "Could not save the scope");
      setConfirmedAt(data.confirmedAt ?? null);
      if (data.scope) setScope(data.scope);
      setDirty(false);
      toast.success(confirm ? "Scope confirmed" : "Scope saved");
      // Navigate first, then refresh so the shared layout header (class badge) re-renders.
      if (confirm && fileCount === 0) router.push(dossierHref(dossierId, "documents"));
      router.refresh();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not save the scope");
    } finally {
      setSaving(null);
    }
  }

  async function prefill() {
    setPrefilling(true);
    try {
      const response = await fetch(`/api/dossiers/${dossierId}/scope/prefill`, { method: "POST" });
      const data = (await response.json().catch(() => ({}))) as {
        suggestions?: ScopeSuggestions;
        scannedFiles?: string[];
        error?: string;
      };
      if (!response.ok || !data.suggestions) throw new Error(data.error ?? "Could not read the documents");
      const suggestions = data.suggestions;
      const next = { ...scope };
      const nextHints: Hints = {};
      let filled = 0;
      for (const [field, target] of Object.entries(SUGGESTION_TARGET) as [ScopeCandidateField, keyof DossierScope][]) {
        const suggestion = suggestions[field];
        if (!suggestion) continue;
        nextHints[target] = { source: suggestion.source.filename, alternatives: suggestion.alternatives };
        if (!isEmpty(next[target])) continue;
        filled += 1;
        if (target === "basicUdiDis" || target === "certificateNumbers") {
          (next[target] as string[]) = [suggestion.value];
        } else if (target === "deviceClass") {
          next.deviceClass = suggestion.value as DossierScope["deviceClass"];
        } else {
          (next[target] as string) = suggestion.value;
        }
      }
      if (suggestions.variants) {
        nextHints.variants = { source: suggestions.variants.sources.join(", "), alternatives: suggestions.variants.alternatives };
        if (next.variants.length === 0 && suggestions.variants.value.length > 0) {
          next.variants = suggestions.variants.value;
          filled += 1;
        }
      }
      setScope(next);
      setHints(nextHints);
      setDirty(true);
      const conflicts = Object.values(nextHints).filter((hint) => hint && hint.alternatives.length > 0).length;
      toast.success(
        `Filled ${filled} field${filled === 1 ? "" : "s"} from ${data.scannedFiles?.length ?? 0} document${data.scannedFiles?.length === 1 ? "" : "s"}${conflicts ? `; ${conflicts} field${conflicts === 1 ? " has" : "s have"} conflicting values` : ""}. Check them, then confirm.`
      );
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not read the documents");
    } finally {
      setPrefilling(false);
    }
  }

  return (
    <div className="mx-auto flex max-w-6xl gap-8 px-6 py-6">
      <form
        className="min-w-0 flex-1 space-y-8"
        onSubmit={(event) => {
          event.preventDefault();
          void save(true);
        }}
        data-testid="dossier-scope-form"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold">Device scope</h2>
            <p className="mt-1 text-sm text-[var(--muted-foreground)]">
              Asked before any file is read. These values decide which slots apply and become the reference values the
              consistency checks compare documents against.
            </p>
          </div>
          <div className="flex items-center gap-2" data-testid="dossier-scope-status">
            {confirmedAt && !dirty ? (
              <Badge variant="success">
                <CheckCircle2 className="mr-1 size-3" aria-hidden />
                Confirmed {new Date(confirmedAt).toLocaleDateString("en-GB")}
              </Badge>
            ) : (
              <Badge variant="warning">{dirty ? "Unsaved changes" : "Not confirmed"}</Badge>
            )}
          </div>
        </div>

        {canEdit && fileCount > 0 && (
          <div className="flex items-center justify-between gap-3 rounded-lg border border-[var(--border)] bg-[var(--muted)]/30 p-3 text-sm">
            <span>
              {fileCount} file{fileCount === 1 ? " is" : "s are"} uploaded. Fill empty fields from the DoC, certificate and
              device description, with the source shown under each field.
            </span>
            <Button type="button" variant="outline" size="sm" onClick={prefill} disabled={prefilling}>
              {prefilling ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <Sparkles className="size-4" aria-hidden />}
              Pre-fill from documents
            </Button>
          </div>
        )}

        <Section title="Manufacturer">
          <Field label="Manufacturer name" required hint={hints.manufacturerName}>
            <Input value={scope.manufacturerName} disabled={disabled} onChange={(e) => update("manufacturerName", e.target.value)} />
          </Field>
          <Field label="SRN" hint={hints.srn}>
            <Input value={scope.srn} disabled={disabled} placeholder="XX-MF-000000000" onChange={(e) => update("srn", e.target.value)} />
          </Field>
        </Section>

        <Section title="Device identity">
          <Field label="Trade name" hint={hints.tradeName}>
            <Input value={scope.tradeName} disabled={disabled} onChange={(e) => update("tradeName", e.target.value)} />
          </Field>
          <Field
            label="Basic UDI-DI(s) in scope"
            required
            hint={hints.basicUdiDis}
            help="The scope key: the notified body samples one Basic UDI-DI. Separate several with commas."
          >
            <Input
              value={scope.basicUdiDis.join(", ")}
              disabled={disabled}
              onChange={(e) => update("basicUdiDis", splitList(e.target.value))}
            />
          </Field>
          <div className="sm:col-span-2">
            <VariantsTable
              variants={scope.variants}
              disabled={disabled}
              hint={hints.variants}
              onChange={(variants) => update("variants", variants)}
            />
          </div>
        </Section>

        <Section title="Classification">
          <Field label="Class" required hint={hints.deviceClass}>
            <div className="flex gap-2" role="radiogroup" aria-label="Class">
              {IVDR_CLASSES.map((value) => (
                <button
                  key={value}
                  type="button"
                  role="radio"
                  aria-checked={scope.deviceClass === value}
                  disabled={disabled}
                  onClick={() => update("deviceClass", value)}
                  className={cn(
                    "h-9 w-12 rounded-md border text-sm font-medium transition-colors",
                    scope.deviceClass === value
                      ? "border-[var(--brand-600)] bg-[var(--brand-600)] text-white"
                      : "border-[var(--border)] hover:bg-[var(--muted)]"
                  )}
                >
                  {value}
                </button>
              ))}
            </div>
          </Field>
          <Field label="Classification rule" required hint={hints.classificationRule}>
            <Input
              value={scope.classificationRule}
              disabled={disabled}
              placeholder="Annex VIII, Rule 3(a)"
              onChange={(e) => update("classificationRule", e.target.value)}
            />
          </Field>
          <div className="sm:col-span-2 text-xs text-[var(--muted-foreground)]">{samplingCodeHint(scope.deviceClass)}</div>
          {scope.deviceClass === "B" ? (
            <Field label="IVR code(s)" help="Placeholder list until the Reg. (EU) 2017/2185 codes are loaded; type the code.">
              <Input value={scope.ivrCodes.join(", ")} disabled={disabled} onChange={(e) => update("ivrCodes", splitList(e.target.value))} />
            </Field>
          ) : (
            <>
              <Field label="EMDN code (level 3)">
                <Input value={scope.emdnCode} disabled={disabled} placeholder="W0105…" onChange={(e) => update("emdnCode", e.target.value)} />
              </Field>
              <Field label="IVP code">
                <Input value={scope.ivpCode} disabled={disabled} onChange={(e) => update("ivpCode", e.target.value)} />
              </Field>
            </>
          )}
          <div className="sm:col-span-2">
            <Label>Device flags</Label>
            <p className="mt-1 text-xs text-[var(--muted-foreground)]">Turn catalogue rows and slots on or off.</p>
            <div className="mt-2 grid grid-cols-1 gap-x-4 gap-y-1.5 sm:grid-cols-2">
              {DEVICE_FLAGS.map((flag) => (
                <label key={flag} className="flex items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    disabled={disabled}
                    checked={scope.flags.includes(flag)}
                    onChange={(e) =>
                      update(
                        "flags",
                        e.target.checked
                          ? [...scope.flags, flag]
                          : scope.flags.filter((value: DeviceFlag) => value !== flag)
                      )
                    }
                  />
                  {DEVICE_FLAG_LABELS[flag]}
                </label>
              ))}
            </div>
          </div>
        </Section>

        <Section title="Notified body and certificate">
          <Field label="Conformity assessment route" hint={hints.conformityRoute}>
            <select
              className={selectClass}
              value={scope.conformityRoute}
              disabled={disabled}
              onChange={(e) => update("conformityRoute", e.target.value)}
            >
              <option value="">Select…</option>
              {[...new Set([...CONFORMITY_ROUTES, ...(scope.conformityRoute ? [scope.conformityRoute] : [])])].map((route) => (
                <option key={route} value={route}>
                  {route}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Notified body name" hint={hints.nbName}>
            <Input value={scope.nbName} disabled={disabled} onChange={(e) => update("nbName", e.target.value)} />
          </Field>
          <Field label="Notified body number" required={scope.deviceClass !== "A"} hint={hints.nbNumber}>
            <Input
              value={scope.nbNumber}
              disabled={disabled}
              inputMode="numeric"
              maxLength={4}
              placeholder="0123"
              onChange={(e) => update("nbNumber", e.target.value.replace(/\D/g, ""))}
            />
          </Field>
          <Field label="Certificate number(s)" hint={hints.certificateNumbers}>
            <Input
              value={scope.certificateNumbers.join(", ")}
              disabled={disabled}
              onChange={(e) => update("certificateNumbers", splitList(e.target.value))}
            />
          </Field>
          <Field label="Certificate expiry">
            <Input type="date" value={scope.certificateExpiry} disabled={disabled} onChange={(e) => update("certificateExpiry", e.target.value)} />
          </Field>
        </Section>

        <Section title="Legacy status, markets and purpose">
          <Field label="Legacy status">
            <select
              className={selectClass}
              value={scope.legacyStatus}
              disabled={disabled}
              onChange={(e) => update("legacyStatus", e.target.value as DossierScope["legacyStatus"])}
            >
              {LEGACY_STATUSES.map((status) => (
                <option key={status} value={status}>
                  {status === "none" ? "Not a legacy device" : LEGACY_DEADLINES[status].label}
                </option>
              ))}
            </select>
          </Field>
          {scope.legacyStatus !== "none" && (
            <>
              <Field label="Directive certificate or DoC date">
                <Input
                  type="date"
                  value={scope.legacyCertificateOrDocDate}
                  disabled={disabled}
                  onChange={(e) => update("legacyCertificateOrDocDate", e.target.value)}
                />
              </Field>
              <p className="sm:col-span-2 rounded-md bg-[var(--muted)]/40 p-2 text-xs" data-testid="dossier-legacy-deadline">
                May be placed on the market until {LEGACY_DEADLINES[scope.legacyStatus].marketUntil}; NB application due by{" "}
                {LEGACY_DEADLINES[scope.legacyStatus].nbApplicationBy}. Conditions (Art. 110(3c)): no significant change in
                design or intended purpose, still compliant with 98/79/EC, IVDR QMS in place.
              </p>
            </>
          )}
          <Field label="Markets">
            <div className="flex gap-4 pt-2 text-sm">
              <label className="flex items-center gap-2">
                <input type="checkbox" checked={scope.marketsEu} disabled={disabled} onChange={(e) => update("marketsEu", e.target.checked)} />
                EU
              </label>
              <label className="flex items-center gap-2">
                <input type="checkbox" checked={scope.marketsUs} disabled={disabled} onChange={(e) => update("marketsUs", e.target.checked)} />
                US (510(k), De Novo, PMA)
              </label>
            </div>
          </Field>
          <Field label="Dossier purpose">
            <select
              className={selectClass}
              value={scope.dossierPurpose ?? ""}
              disabled={disabled}
              onChange={(e) => update("dossierPurpose", (e.target.value || null) as DossierScope["dossierPurpose"])}
            >
              <option value="">Select…</option>
              {DOSSIER_PURPOSES.map((purpose) => (
                <option key={purpose} value={purpose}>
                  {DOSSIER_PURPOSE_LABELS[purpose]}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Submission language(s)" help="e.g. EN, DE, FR">
            <Input value={scope.languages.join(", ")} disabled={disabled} onChange={(e) => update("languages", splitList(e.target.value))} />
          </Field>
        </Section>

        {canEdit && (
          <div className="sticky bottom-0 -mx-6 flex items-center justify-end gap-2 border-t border-[var(--border)] bg-[var(--background)] px-6 py-3">
            {missing.length > 0 && (
              <span className="mr-auto text-xs text-[var(--muted-foreground)]">To confirm, fill in: {missing.join(", ")}</span>
            )}
            <Button type="button" variant="outline" disabled={saving != null} onClick={() => save(false)}>
              {saving === "draft" && <Loader2 className="size-4 animate-spin" aria-hidden />}
              Save draft
            </Button>
            <Button type="submit" disabled={saving != null || missing.length > 0}>
              {saving === "confirm" && <Loader2 className="size-4 animate-spin" aria-hidden />}
              Confirm scope
            </Button>
          </div>
        )}
      </form>

      <aside className="hidden w-72 shrink-0 lg:block" data-testid="dossier-applicable-slots">
        <div className="sticky top-6 rounded-lg border border-[var(--border)] bg-[var(--card)] p-4">
          <h3 className="text-sm font-semibold">Slots that apply</h3>
          <p className="mt-1 text-xs text-[var(--muted-foreground)]">
            {slotsByState.required.length} required for this scope
            {scope.deviceClass ? ` (class ${scope.deviceClass})` : ""}. Updates as you change class and flags.
          </p>
          <ul className="mt-3 max-h-[60vh] space-y-1 overflow-auto text-xs">
            {slotsByState.required.map((slot) => (
              <li key={slot.key} className="flex justify-between gap-2" data-slot={slot.key}>
                <span>{slotLabelForScope(slot, applicability)}</span>
                <span className="shrink-0 text-[var(--muted-foreground)]">{SLOT_GROUP_LABELS[slot.group]}</span>
              </li>
            ))}
          </ul>
          {slotsByState.notApplicable.length > 0 && (
            <p className="mt-3 text-xs text-[var(--muted-foreground)]">
              Not applicable: {slotsByState.notApplicable.map((slot) => slot.label).join("; ")}
            </p>
          )}
          {fileCount === 0 && confirmedAt && (
            <Link href={dossierHref(dossierId, "documents")} className="mt-4 block text-sm font-medium text-[var(--brand-600)] hover:underline">
              Next: upload the files →
            </Link>
          )}
        </div>
      </aside>
    </div>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <fieldset className="rounded-lg border border-[var(--border)] bg-[var(--card)] p-4">
      <legend className="px-1 text-sm font-semibold">{title}</legend>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">{children}</div>
    </fieldset>
  );
}

function Field({
  label,
  required,
  help,
  hint,
  children,
}: {
  label: string;
  required?: boolean;
  help?: string;
  hint?: Hint;
  children: React.ReactNode;
}) {
  const id = useId();
  const control = isValidElement<{ id?: string }>(children)
    ? cloneElement(children, { id: children.props.id ?? id })
    : children;
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id}>
        {label}
        {required && <span className="ml-0.5 text-[var(--destructive)]">*</span>}
      </Label>
      {control}
      {help && <p className="text-xs text-[var(--muted-foreground)]">{help}</p>}
      {hint && <HintLine hint={hint} />}
    </div>
  );
}

function HintLine({ hint }: { hint: Hint }) {
  return (
    <div className="space-y-0.5 text-xs" data-testid="dossier-scope-hint">
      <p className="text-[var(--muted-foreground)]">From {hint.source}</p>
      {hint.alternatives.map((alternative) => (
        <p key={`${alternative.value}-${alternative.filename}`} className="text-amber-700">
          Also seen: <span className="font-mono">{alternative.value}</span> in {alternative.filename}
        </p>
      ))}
    </div>
  );
}

function VariantsTable({
  variants,
  disabled,
  hint,
  onChange,
}: {
  variants: DossierVariant[];
  disabled: boolean;
  hint?: Hint;
  onChange: (variants: DossierVariant[]) => void;
}) {
  const set = (index: number, patch: Partial<DossierVariant>) =>
    onChange(variants.map((variant, i) => (i === index ? { ...variant, ...patch } : variant)));
  return (
    <div>
      <Label>Variants (catalogue number → UDI-DI)</Label>
      <p className="mt-1 text-xs text-[var(--muted-foreground)]">Compared with the variant table and label UDI carriers.</p>
      <table className="mt-2 w-full text-sm" data-testid="dossier-variants">
        <thead>
          <tr className="text-left text-xs text-[var(--muted-foreground)]">
            <th className="pb-1 pr-2 font-medium">Catalogue no. (REF)</th>
            <th className="pb-1 pr-2 font-medium">Configuration</th>
            <th className="pb-1 pr-2 font-medium">UDI-DI</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {variants.map((variant, index) => (
            <tr key={index}>
              <td className="pb-1 pr-2">
                <Input value={variant.catalogueNumber} disabled={disabled} onChange={(e) => set(index, { catalogueNumber: e.target.value })} />
              </td>
              <td className="pb-1 pr-2">
                <Input value={variant.name} disabled={disabled} onChange={(e) => set(index, { name: e.target.value })} />
              </td>
              <td className="pb-1 pr-2">
                <Input value={variant.udiDi} disabled={disabled} onChange={(e) => set(index, { udiDi: e.target.value })} />
              </td>
              <td className="pb-1">
                {!disabled && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    aria-label="Remove variant"
                    onClick={() => onChange(variants.filter((_, i) => i !== index))}
                  >
                    <Trash2 className="size-4" aria-hidden />
                  </Button>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {!disabled && (
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="mt-1"
          onClick={() => onChange([...variants, { catalogueNumber: "", name: "", udiDi: "" }])}
        >
          <Plus className="size-4" aria-hidden />
          Add variant
        </Button>
      )}
      {hint && <HintLine hint={hint} />}
    </div>
  );
}
