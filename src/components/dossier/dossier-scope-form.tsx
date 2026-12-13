"use client";

import { cloneElement, isValidElement, useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AlertCircle, Check, CheckCircle2, Loader2, Plus, Sparkles, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectSeparator,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useAutoSave, type AutoSaveContext } from "@/hooks/use-auto-save";
import { cn } from "@/lib/utils";
import {
  deviceFlagLabel,
  CLASSES_BY_PRODUCT,
  FLAGS_BY_PRODUCT,
  SELF_CERTIFIED_CLASSES,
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
  LEGACY_STATUSES_BY_PRODUCT,
  MDR_CONFORMITY_ROUTES,
  DEVICE_TYPES,
  EU_REGULATION_LABEL,
  missingRequiredScopeFields,
  samplingCodeHint,
  DEVICE_TYPE_LABEL,
  US_CLASSES,
  US_PATHWAY_LABEL,
  US_PATHWAYS,
  US_USE_TYPE_LABEL,
  US_USE_TYPES,
  type UsPredicate,
  type UsScope,
  type DossierScope,
  type DossierVariant,
} from "@/lib/dossier/scope";
import type { ScopeCandidateField, ScopeSuggestions } from "@/lib/dossier/scope-extract";

type Hint = {
  source: string;
  alternatives: { value: string; filename: string }[];
  /** The field already held a different value; the documents say this. */
  documentValue?: string;
};
type Hints = Partial<Record<keyof DossierScope, Hint>>;

const SUGGESTION_TARGET: Partial<Record<ScopeCandidateField, keyof DossierScope>> = {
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

type UsHintKey = "deviceClass" | "productCode" | "regulationNumber" | "submissionNumber" | "predicate";
type UsHints = Partial<Record<UsHintKey, Hint>>;

/** US pre-fill candidates → fields of the scope's `us` block. */
const US_SUGGESTION_TARGET: Partial<Record<ScopeCandidateField, UsHintKey>> = {
  usClass: "deviceClass",
  usProductCode: "productCode",
  usRegulationNumber: "regulationNumber",
  usSubmissionNumber: "submissionNumber",
  usPredicate: "predicate",
};

function usValue(us: UsScope, key: UsHintKey): string {
  if (key === "predicate") return us.predicates[0]?.submissionNumber ?? "";
  return us[key] ?? "";
}

function withUsValue(us: UsScope, key: UsHintKey, value: string): UsScope {
  if (key === "predicate") {
    const [first, ...rest] = us.predicates;
    return { ...us, predicates: [{ ...(first ?? { name: "", manufacturer: "" }), submissionNumber: value }, ...rest] };
  }
  if (key === "deviceClass") return { ...us, deviceClass: (US_CLASSES as readonly string[]).includes(value) ? (value as UsScope["deviceClass"]) : us.deviceClass };
  return { ...us, [key]: value };
}

const splitList = (value: string) =>
  value
    .split(/[\n,;]/)
    .map((item) => item.trim())
    .filter(Boolean);

function isEmpty(value: unknown): boolean {
  return value == null || value === "" || (Array.isArray(value) && value.length === 0);
}

/** Scope patch that sets one pre-fill target to a document value. */
function withValue(target: keyof DossierScope, value: string): Partial<DossierScope> {
  if (target === "basicUdiDis" || target === "certificateNumbers") return { [target]: [value] };
  if (target === "deviceClass") return { deviceClass: value as DossierScope["deviceClass"] };
  return { [target]: value };
}

function sameScope(a: DossierScope, b: DossierScope): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

function holdsValue(scope: DossierScope, target: keyof DossierScope, value: string): boolean {
  const current = scope[target];
  const same = (a: string) => a.trim().toLowerCase() === value.trim().toLowerCase();
  return Array.isArray(current) ? current.some((item) => typeof item === "string" && same(item)) : same(String(current ?? ""));
}

const formatDeadline = (iso: string) =>
  new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });

/** Legacy options read better without repeating "98/79/EC" on every line (the group label carries it). */
const LEGACY_SHORT_LABELS: Record<Exclude<DossierScope["legacyStatus"], "none">, string> = {
  directive_certificate: "Notified body certificate",
  self_declared_now_d: "Self-declared, now class D",
  self_declared_now_c: "Self-declared, now class C",
  self_declared_now_b_or_sterile_a: "Self-declared, now class B or sterile A",
  mdr_iii_iib_implantable: "Certified, class III or IIb implantable",
  mdr_other_certified: "Certified or self-declared, other classes",
};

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
  // Once confirmed, an edit clears the confirmation; say so where the user is
  // typing, or Run checks is refused later with no visible reason.
  const [wasConfirmed, setWasConfirmed] = useState(initialConfirmedAt != null);
  const [hints, setHints] = useState<Hints>({});
  const [usHints, setUsHints] = useState<UsHints>({});
  const [confirming, setConfirming] = useState(false);
  const [showMissing, setShowMissing] = useState(false);
  const [prefilling, setPrefilling] = useState(false);
  const disabled = !canEdit;
  const savedClass = useRef(initialScope.deviceClass);
  // Set once React owns the inputs: text typed into the server-rendered form before then is lost on hydration.
  const formRef = useRef<HTMLFormElement>(null);
  useEffect(() => formRef.current?.setAttribute("data-hydrated", "true"), []);

  // The newest edits, for the confirm handler: an edit typed while the confirm
  // request is in flight is not part of what was confirmed. Write the ref in
  // the same tick as the keystroke — waiting for layout would miss a confirm
  // that returns before React paints.
  const latestScope = useRef(initialScope);
  useLayoutEffect(() => {
    latestScope.current = scope;
  }, [scope]);

  function writeScope(next: DossierScope) {
    latestScope.current = next;
    setScope(next);
  }

  function update<K extends keyof DossierScope>(key: K, value: DossierScope[K]) {
    writeScope({ ...latestScope.current, [key]: value });
    // Any edit unconfirms (the server clears it on the next save too).
    setConfirmedAt(null);
  }

  function updateUs(patch: Partial<DossierScope["us"]>) {
    const current = latestScope.current;
    writeScope({ ...current, us: { ...current.us, ...patch } });
    setConfirmedAt(null);
  }

  function commit(next: DossierScope) {
    writeScope(next);
    setConfirmedAt(null);
  }

  // Drafts save themselves like report sections: 1.5 s after the last edit,
  // and with a keepalive POST if the tab closes or the user navigates away.
  const persistDraft = useCallback(
    async (value: DossierScope, context?: AutoSaveContext) => {
      const response = await fetch(`/api/dossiers/${dossierId}/scope`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ scope: value, confirm: false }),
        signal: context?.signal,
      });
      const data = (await response.json().catch(() => ({}))) as { error?: string; confirmedAt?: string | null };
      if (!response.ok) throw new Error(data.error ?? "Could not save the scope");
      // The badge follows the server: a draft that matches the confirmed scope keeps it, a change clears it.
      if (sameScope(value, latestScope.current)) setConfirmedAt(data.confirmedAt ?? null);
      // The header's class badge is server-rendered.
      if (value.deviceClass !== savedClass.current) {
        savedClass.current = value.deviceClass;
        router.refresh();
      }
    },
    [dossierId, router]
  );
  const autosave = useAutoSave({
    value: scope,
    onSave: persistDraft,
    enabled: canEdit && !confirming,
    persistOnLeave: canEdit,
    beaconUrl: `/api/dossiers/${dossierId}/scope`,
    beaconSerialize: (value) => JSON.stringify({ scope: value, confirm: false }),
    // Safari drops fetch keepalive on unload; the scope route accepts the beacon POST.
    beaconOnUnload: true,
  });

  const applicability = useMemo(() => applicabilityScopeOf(scope), [scope]);
  const slotsByState = useMemo(() => {
    const required = DOSSIER_SLOTS.filter((slot) => slotApplicability(slot, applicability) === "required");
    const notApplicable = DOSSIER_SLOTS.filter((slot) => slotApplicability(slot, applicability) === "not_applicable");
    return { required, notApplicable };
  }, [applicability]);
  const missing = missingRequiredScopeFields(scope);
  /** Red outline on a required field only after a confirm attempt. */
  const flag = (name: string) => showMissing && missing.includes(name);

  async function confirmScope() {
    if (missing.length > 0) {
      setShowMissing(true);
      // Keep this in the footer, not a toast: bottom-right toasts sit on Confirm.
      requestAnimationFrame(() => {
        const first = document.querySelector<HTMLElement>('[data-missing="true"]');
        first?.scrollIntoView({ behavior: "smooth", block: "center" });
        first?.querySelector<HTMLElement>("input, button")?.focus({ preventScroll: true });
      });
      return;
    }
    const confirmed = latestScope.current;
    // Re-confirming an already-onboarded scope must stay on Scope. Navigating
    // to Documents on every confirm raced an edit typed after the click: the
    // fetch returned, we left the tab, and reload had no badge.
    const stayOnScope = wasConfirmed;
    // Let any pending draft land first, while autosave is still enabled:
    // disabling it aborts an in-flight save on the client, but the server
    // may still apply it after the confirmation.
    await autosave.flush().catch(() => {});
    setConfirming(true);
    try {
      const response = await fetch(`/api/dossiers/${dossierId}/scope`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ scope: confirmed, confirm: true }),
      });
      const data = (await response.json().catch(() => ({}))) as {
        error?: string;
        confirmedAt?: string | null;
        scope?: DossierScope;
      };
      if (!response.ok) throw new Error(data.error ?? "Could not confirm the scope");
      autosave.markPersisted(confirmed);
      savedClass.current = confirmed.deviceClass;
      if (!sameScope(latestScope.current, confirmed)) {
        // Edited while confirming: the edit saves as a draft next and clears the confirmation.
        setConfirmedAt(null);
        toast.message("Scope confirmed, but you changed it since. Confirm again after your edit.");
        return;
      }
      setConfirmedAt(data.confirmedAt ?? null);
      if (data.confirmedAt) setWasConfirmed(true);
      toast.success("Scope confirmed");
      // First confirm with no files: take them to upload. A later re-confirm
      // stays here so an in-flight keystroke is not confirmed-and-navigated.
      if (fileCount === 0 && !stayOnScope) {
        await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
        if (!sameScope(latestScope.current, confirmed)) {
          setConfirmedAt(null);
          toast.message("Scope confirmed, but you changed it since. Confirm again after your edit.");
          return;
        }
        router.push(dossierHref(dossierId, "documents"));
      }
      router.refresh();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not confirm the scope");
    } finally {
      setConfirming(false);
    }
  }

  function applyDocumentValues(targets: (keyof DossierScope)[]) {
    const patch: Partial<DossierScope> = {};
    for (const target of targets) {
      const value = hints[target]?.documentValue;
      if (value) Object.assign(patch, withValue(target, value));
    }
    setScope((current) => ({ ...current, ...patch }));
    setConfirmedAt(null);
    setHints((current) => {
      const nextHints = { ...current };
      for (const target of targets) if (nextHints[target]) nextHints[target] = { ...nextHints[target]!, documentValue: undefined };
      return nextHints;
    });
  }
  const differingTargets = (Object.keys(hints) as (keyof DossierScope)[]).filter((key) => hints[key]?.documentValue);
  /** Hint with its "use the document's value" action bound to the field. */
  const hintFor = (target: keyof DossierScope): BoundHint | undefined => {
    const hint = hints[target];
    if (!hint) return undefined;
    return { ...hint, onUse: canEdit && hint.documentValue ? () => applyDocumentValues([target]) : undefined };
  };

  function applyUsDocumentValue(key: UsHintKey) {
    const value = usHints[key]?.documentValue;
    if (!value) return;
    setScope((current) => ({ ...current, us: withUsValue(current.us, key, value) }));
    setConfirmedAt(null);
    setUsHints((current) => ({ ...current, [key]: { ...current[key]!, documentValue: undefined } }));
  }
  const usHintFor = (key: UsHintKey): BoundHint | undefined => {
    const hint = usHints[key];
    if (!hint) return undefined;
    return { ...hint, onUse: canEdit && hint.documentValue ? () => applyUsDocumentValue(key) : undefined };
  };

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
      const nextUsHints: UsHints = {};
      for (const [field, key] of Object.entries(US_SUGGESTION_TARGET) as [ScopeCandidateField, UsHintKey][]) {
        const suggestion = suggestions[field];
        if (!suggestion) continue;
        nextUsHints[key] = { source: suggestion.source.filename, alternatives: suggestion.alternatives };
        const current = usValue(next.us, key);
        if (current) {
          if (current !== suggestion.value) nextUsHints[key]!.documentValue = suggestion.value;
          continue;
        }
        filled += 1;
        next.us = withUsValue(next.us, key, suggestion.value);
      }
      setUsHints(nextUsHints);
      for (const [field, target] of Object.entries(SUGGESTION_TARGET) as [ScopeCandidateField, keyof DossierScope][]) {
        const suggestion = suggestions[field];
        if (!suggestion) continue;
        nextHints[target] = { source: suggestion.source.filename, alternatives: suggestion.alternatives };
        if (!isEmpty(next[target])) {
          // Never overwrite what someone typed; offer the document's value instead.
          if (!holdsValue(next, target, suggestion.value)) nextHints[target]!.documentValue = suggestion.value;
          continue;
        }
        filled += 1;
        Object.assign(next, withValue(target, suggestion.value));
      }
      if (suggestions.variants) {
        nextHints.variants = { source: suggestions.variants.sources.join(", "), alternatives: suggestions.variants.alternatives };
        if (next.variants.length === 0 && suggestions.variants.value.length > 0) {
          next.variants = suggestions.variants.value;
          filled += 1;
        }
      }
      writeScope(next);
      setHints(nextHints);
      if (filled > 0) setConfirmedAt(null);
      const conflicts = Object.values(nextHints).filter((hint) => hint && hint.alternatives.length > 0).length;
      const differing = Object.values(nextHints).filter((hint) => hint?.documentValue).length;
      toast.success(
        [
          `Filled ${filled} empty field${filled === 1 ? "" : "s"} from ${data.scannedFiles?.length ?? 0} document${data.scannedFiles?.length === 1 ? "" : "s"}.`,
          differing ? `${differing} filled field${differing === 1 ? " differs" : "s differ"} from the documents.` : "",
          conflicts ? `${conflicts} field${conflicts === 1 ? " has" : "s have"} conflicting values.` : "",
          "Check them, then confirm.",
        ]
          .filter(Boolean)
          .join(" ")
      );
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not read the documents");
    } finally {
      setPrefilling(false);
    }
  }

  return (
    <form
      className="absolute inset-0 flex min-h-0 flex-col overflow-hidden"
      onSubmit={(event) => {
        event.preventDefault();
        void confirmScope();
      }}
      data-testid="dossier-scope-form"
      ref={formRef}
    >
      <div className="min-h-0 flex-1 overflow-auto" data-testid="dossier-scope-scroll">
        <div className="mx-auto flex max-w-6xl gap-8 px-6 py-6">
          <div className="min-w-0 flex-1 space-y-8">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold">Device scope</h2>
            <p className="mt-1 text-sm text-[var(--muted-foreground)]">
              Asked before any file is read. These values decide which slots apply and become the reference values the
              consistency checks compare documents against.
            </p>
          </div>
          <div className="flex items-center gap-3">
            {canEdit && <SaveStatus status={autosave.status} />}
            <div data-testid="dossier-scope-status">
              {confirmedAt ? (
                <Badge variant="success">
                  <CheckCircle2 className="mr-1 size-3" aria-hidden />
                  Confirmed {new Date(confirmedAt).toLocaleDateString("en-GB")}
                </Badge>
              ) : (
                <Badge variant="warning">Not confirmed</Badge>
              )}
            </div>
          </div>
        </div>

        {canEdit && wasConfirmed && !confirmedAt && (
          <p className="rounded-md bg-amber-50 p-2 text-sm text-amber-900" data-testid="dossier-scope-unconfirmed">
            You changed the scope after it was confirmed, so it needs confirming again before the checks can run.
          </p>
        )}

        {canEdit && fileCount > 0 && (
          <div className="flex items-center justify-between gap-3 rounded-lg border border-[var(--border)] bg-[var(--muted)]/30 p-3 text-sm">
            <span>
              {fileCount} file{fileCount === 1 ? " is" : "s are"} uploaded. Fill empty fields from the DoC, certificate and
              device description, with the source shown under each field.
            </span>
            <div className="flex shrink-0 items-center gap-2">
              {differingTargets.length > 0 && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => applyDocumentValues(differingTargets)}
                  data-testid="dossier-scope-use-all"
                >
                  Use all {differingTargets.length} document value{differingTargets.length === 1 ? "" : "s"}
                </Button>
              )}
              <Button type="button" variant="outline" size="sm" onClick={prefill} disabled={prefilling}>
                {prefilling ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <Sparkles className="size-4" aria-hidden />}
                Pre-fill from documents
              </Button>
            </div>
          </div>
        )}

        <Section title="Markets">
          <Field label="Markets" required missing={flag("Market")} help="Each market adds its own checks, slots and requirements. Unticking a market keeps what you typed for it.">
            <div className="flex gap-4 pt-2 text-sm" data-testid="dossier-scope-markets">
              <label className="flex items-center gap-2">
                <input type="checkbox" checked={scope.marketsEu} disabled={disabled} onChange={(e) => update("marketsEu", e.target.checked)} />
                EU ({EU_REGULATION_LABEL[scope.product]})
              </label>
              <label className="flex items-center gap-2">
                <input type="checkbox" checked={scope.marketsUs} disabled={disabled} onChange={(e) => update("marketsUs", e.target.checked)} />
                US (FDA: 510(k), De Novo, PMA)
              </label>
            </div>
          </Field>
          <Field label="Device type" help="Decides the EU regulation, the classes, the flags and the slots.">
            <div className="flex gap-2 pt-1" role="radiogroup" aria-label="Device type" data-testid="dossier-scope-product">
              {DEVICE_TYPES.map((value) => (
                <button
                  key={value}
                  type="button"
                  role="radio"
                  aria-checked={scope.product === value}
                  disabled={disabled}
                  onClick={() => {
                    if (value === scope.product) return;
                    // Class, flags and legacy status are per device type; the boundary drops the ones that no longer fit.
                    commit({ ...scope, product: value, deviceClass: null, flags: scope.flags.filter((f) => FLAGS_BY_PRODUCT[value].includes(f)), legacyStatus: "none", conformityRoute: "" });
                  }}
                  className={cn(
                    "h-9 rounded-md border px-3 text-sm font-medium transition-colors",
                    scope.product === value ? "border-[var(--brand-600)] bg-[var(--brand-600)] text-white" : "border-[var(--border)] hover:bg-[var(--muted)]"
                  )}
                >
                  {DEVICE_TYPE_LABEL[value]}
                </button>
              ))}
            </div>
          </Field>
        </Section>

        <Section title="Manufacturer">
          <Field label="Manufacturer name" required missing={flag("Manufacturer")} hint={hintFor("manufacturerName")}>
            <Input value={scope.manufacturerName} disabled={disabled} onChange={(e) => update("manufacturerName", e.target.value)} />
          </Field>
          <Field label="SRN" hint={hintFor("srn")}>
            <Input value={scope.srn} disabled={disabled} placeholder="XX-MF-000000000" onChange={(e) => update("srn", e.target.value)} />
          </Field>
        </Section>

        <Section title="Device identity">
          <Field label="Trade name" required={scope.marketsUs} missing={flag("Trade name")} hint={hintFor("tradeName")}>
            <Input value={scope.tradeName} disabled={disabled} onChange={(e) => update("tradeName", e.target.value)} />
          </Field>
          <Field
            label="Basic UDI-DI(s) in scope"
            required={scope.marketsEu}
            missing={flag("Basic UDI-DI")}
            hint={hintFor("basicUdiDis")}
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

        {scope.marketsEu && (
        <>
        <Section title={`EU classification (${EU_REGULATION_LABEL[scope.product]})`}>
          <Field label="Class" required missing={flag("Class")} hint={hintFor("deviceClass")}>
            <div className="flex gap-2" role="radiogroup" aria-label="Class">
              {CLASSES_BY_PRODUCT[scope.product].map((value) => (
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
          <Field label="Classification rule" required missing={flag("Classification rule")} hint={hintFor("classificationRule")}>
            <Input
              value={scope.classificationRule}
              disabled={disabled}
              placeholder={scope.product === "md" ? "Annex VIII, Rule 8" : "Annex VIII, Rule 3(a)"}
              onChange={(e) => update("classificationRule", e.target.value)}
            />
          </Field>
          <div className="sm:col-span-2 text-xs text-[var(--muted-foreground)]">{samplingCodeHint(scope.deviceClass)}</div>
          {scope.product === "md" ? (
            <Field label="EMDN code">
              <Input value={scope.emdnCode} disabled={disabled} placeholder="P0908…" onChange={(e) => update("emdnCode", e.target.value)} />
            </Field>
          ) : scope.deviceClass === "B" ? (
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
              {FLAGS_BY_PRODUCT[scope.product].map((flag) => (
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
                  {deviceFlagLabel(flag, scope.product)}
                </label>
              ))}
            </div>
          </div>
        </Section>

        <Section title="EU notified body and certificate">
          <Field label="Conformity assessment route" hint={hintFor("conformityRoute")}>
            <ScopeSelect
              value={scope.conformityRoute}
              disabled={disabled}
              placeholder="Select a route"
              onChange={(value) => update("conformityRoute", value)}
            >
              {[...new Set([...(scope.product === "md" ? MDR_CONFORMITY_ROUTES : CONFORMITY_ROUTES), ...(scope.conformityRoute ? [scope.conformityRoute] : [])])].map((route) => (
                <SelectItem key={route} value={route}>
                  {route}
                </SelectItem>
              ))}
            </ScopeSelect>
          </Field>
          <Field label="Notified body name" hint={hintFor("nbName")}>
            <Input value={scope.nbName} disabled={disabled} onChange={(e) => update("nbName", e.target.value)} />
          </Field>
          <Field
            label="Notified body number"
            required={!scope.deviceClass || !SELF_CERTIFIED_CLASSES.includes(scope.deviceClass)}
            missing={flag("Notified body number")}
            hint={hintFor("nbNumber")}>
            <Input
              value={scope.nbNumber}
              disabled={disabled}
              inputMode="numeric"
              maxLength={4}
              placeholder="0123"
              onChange={(e) => update("nbNumber", e.target.value.replace(/\D/g, ""))}
            />
          </Field>
          <Field label="Certificate number(s)" hint={hintFor("certificateNumbers")}>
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
        </>
        )}

        {scope.marketsUs && (
          <UsScopeSection
            us={scope.us}
            disabled={disabled}
            flag={flag}
            hintFor={(key) => usHintFor(key)}
            onChange={updateUs}
          />
        )}

        {scope.marketsEu && (
        <Section title="EU legacy status">
          <Field label="Legacy status">
            <ScopeSelect
              value={scope.legacyStatus}
              disabled={disabled}
              onChange={(value) => update("legacyStatus", value as DossierScope["legacyStatus"])}
            >
              <SelectItem value="none" description={`New device, or already certified under the ${EU_REGULATION_LABEL[scope.product]}`}>
                Not a legacy device
              </SelectItem>
              <SelectSeparator />
              <SelectGroup>
                <SelectLabel>{scope.product === "md" ? "Legacy under Directives 93/42/EEC, 90/385/EEC (Art. 120)" : "Legacy under Directive 98/79/EC (Art. 110)"}</SelectLabel>
                {LEGACY_STATUSES_BY_PRODUCT[scope.product].map((status) => (
                  <SelectItem
                    key={status}
                    value={status}
                    description={`On the market until ${formatDeadline(LEGACY_DEADLINES[status].marketUntil)} · NB application by ${formatDeadline(LEGACY_DEADLINES[status].nbApplicationBy)}`}
                  >
                    {LEGACY_SHORT_LABELS[status]}
                  </SelectItem>
                ))}
              </SelectGroup>
            </ScopeSelect>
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
                {LEGACY_DEADLINES[scope.legacyStatus].nbApplicationBy}.{" "}
                {scope.product === "md"
                  ? "Conditions (Art. 120(3c)): no significant change in design or intended purpose, still compliant with the Directive, MDR QMS in place, written NB agreement by 26 Sep 2024."
                  : "Conditions (Art. 110(3c)): no significant change in design or intended purpose, still compliant with 98/79/EC, IVDR QMS in place."}
              </p>
            </>
          )}
        </Section>
        )}

        <Section title="Purpose">
          <Field label="Dossier purpose">
            <ScopeSelect
              value={scope.dossierPurpose ?? ""}
              disabled={disabled}
              placeholder="Select a purpose"
              onChange={(value) => update("dossierPurpose", (value || null) as DossierScope["dossierPurpose"])}
            >
              {DOSSIER_PURPOSES.map((purpose) => (
                <SelectItem key={purpose} value={purpose}>
                  {DOSSIER_PURPOSE_LABELS[purpose]}
                </SelectItem>
              ))}
            </ScopeSelect>
          </Field>
          <Field label="Submission language(s)" help="e.g. EN, DE, FR">
            <Input value={scope.languages.join(", ")} disabled={disabled} onChange={(e) => update("languages", splitList(e.target.value))} />
          </Field>
        </Section>

          </div>

          <aside className="hidden w-72 shrink-0 lg:block" data-testid="dossier-applicable-slots">
            <div className="sticky top-4 flex max-h-[calc(100dvh-14rem)] flex-col overflow-hidden rounded-lg border border-[var(--border)] bg-[var(--card)] p-4">
              <h3 className="text-sm font-semibold">Slots that apply</h3>
              <p className="mt-1 text-xs text-[var(--muted-foreground)]">
                {slotsByState.required.length} required for this scope
                {scope.deviceClass ? ` (class ${scope.deviceClass})` : ""}. Updates as you change class and flags.
              </p>
              <ul className="mt-3 min-h-0 flex-1 space-y-1 overflow-auto text-xs">
                {slotsByState.required.map((slot) => (
                  <li key={slot.key} className="flex justify-between gap-2" data-slot={slot.key}>
                    <span>{slotLabelForScope(slot, applicability)}</span>
                    <span className="shrink-0 text-[var(--muted-foreground)]">{SLOT_GROUP_LABELS[slot.group]}</span>
                  </li>
                ))}
              </ul>
              {slotsByState.notApplicable.length > 0 && (
                <p className="mt-3 shrink-0 text-xs text-[var(--muted-foreground)]">
                  Not applicable: {slotsByState.notApplicable.map((slot) => slot.label).join("; ")}
                </p>
              )}
              {fileCount === 0 && confirmedAt && (
                <Link href={dossierHref(dossierId, "documents")} className="mt-4 block shrink-0 text-sm font-medium text-[var(--brand-600)] hover:underline">
                  Next: upload the files →
                </Link>
              )}
            </div>
          </aside>
        </div>
      </div>

      {canEdit && (
        <div
          className="flex shrink-0 items-center justify-end gap-2 border-t border-[var(--border)] bg-[var(--background)] px-6 py-3"
          data-testid="dossier-scope-footer"
        >
          {missing.length > 0 && (
            <span
              className={cn("mr-auto text-xs", showMissing ? "text-[var(--destructive)]" : "text-[var(--muted-foreground)]")}
              data-testid="dossier-scope-missing"
            >
              To confirm, fill in: {missing.join(", ")}
            </span>
          )}
          <Button type="submit" disabled={confirming}>
            {confirming && <Loader2 className="size-4 animate-spin" aria-hidden />}
            Confirm scope
          </Button>
        </div>
      )}
    </form>
  );
}

function SaveStatus({ status }: { status: "idle" | "saving" | "saved" | "error" }) {
  if (status === "idle") return null;
  return (
    <span className="flex items-center gap-1 text-xs text-[var(--muted-foreground)]" data-testid="dossier-scope-save-status" aria-live="polite">
      {status === "saving" && (
        <>
          <Loader2 className="size-3 animate-spin" aria-hidden />
          Saving…
        </>
      )}
      {status === "saved" && (
        <>
          <Check className="size-3" aria-hidden />
          Draft saved
        </>
      )}
      {status === "error" && (
        <span className="flex items-center gap-1 text-[var(--destructive)]">
          <AlertCircle className="size-3" aria-hidden />
          Could not save. Check your connection.
        </span>
      )}
    </span>
  );
}

/** Radix select; `id` goes on the trigger so the Field label points at it. */
function ScopeSelect({
  id,
  value,
  disabled,
  placeholder,
  onChange,
  children,
}: {
  id?: string;
  value: string;
  disabled?: boolean;
  placeholder?: string;
  onChange: (value: string) => void;
  children: React.ReactNode;
}) {
  return (
    <Select value={value || undefined} onValueChange={onChange} disabled={disabled}>
      <SelectTrigger id={id} className="bg-[var(--background)]">
        <SelectValue placeholder={placeholder} />
      </SelectTrigger>
      <SelectContent>{children}</SelectContent>
    </Select>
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
  missing,
  help,
  hint,
  children,
}: {
  label: string;
  required?: boolean;
  missing?: boolean;
  help?: string;
  hint?: BoundHint;
  children: React.ReactNode;
}) {
  const id = useId();
  const control = isValidElement<{ id?: string }>(children)
    ? cloneElement(children, { id: children.props.id ?? id })
    : children;
  return (
    <div
      className={cn("space-y-1.5", missing && "[&_input]:border-[var(--destructive)] [&_[role=radio]]:border-[var(--destructive)]")}
      data-missing={missing ? "true" : undefined}
    >
      <Label htmlFor={id}>
        {label}
        {required && <span className="ml-0.5 text-[var(--destructive)]">*</span>}
      </Label>
      {control}
      {missing && <p className="text-xs text-[var(--destructive)]">Required to confirm the scope.</p>}
      {help && <p className="text-xs text-[var(--muted-foreground)]">{help}</p>}
      {hint && <HintLine hint={hint} />}
    </div>
  );
}

type BoundHint = Hint & { onUse?: () => void };

function HintLine({ hint }: { hint: BoundHint }) {
  return (
    <div className="space-y-0.5 text-xs" data-testid="dossier-scope-hint">
      {hint.documentValue ? (
        <p className="flex flex-wrap items-center gap-x-2 text-amber-800" data-testid="dossier-scope-differs">
          <span>
            {hint.source} says <span className="font-mono">{hint.documentValue}</span>
          </span>
          {hint.onUse && (
            <button
              type="button"
              onClick={hint.onUse}
              className="font-medium text-[var(--brand-700)] underline underline-offset-2 hover:text-[var(--brand-900)]"
            >
              Use this
            </button>
          )}
        </p>
      ) : (
        <p className="text-[var(--muted-foreground)]">From {hint.source}</p>
      )}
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

function UsScopeSection({
  us,
  disabled,
  flag,
  hintFor,
  onChange,
}: {
  us: UsScope;
  disabled: boolean;
  flag: (name: string) => boolean;
  hintFor: (key: UsHintKey) => BoundHint | undefined;
  /** A patch, merged into the newest state: two edits before a re-render must not overwrite each other. */
  onChange: (patch: Partial<UsScope>) => void;
}) {
  const set = <K extends keyof UsScope>(key: K, value: UsScope[K]) => onChange({ [key]: value } as Partial<UsScope>);
  const predicates = us.predicates.length > 0 ? us.predicates : [{ submissionNumber: "", name: "", manufacturer: "" }];
  const setPredicate = (index: number, patch: Partial<UsPredicate>) =>
    set(
      "predicates",
      predicates.map((p, i) => (i === index ? { ...p, ...patch } : p)).filter((p, i) => i === 0 || p.submissionNumber || p.name)
    );
  return (
    <fieldset className="rounded-lg border border-[var(--border)] bg-[var(--card)] p-4" data-testid="dossier-scope-us">
      <legend className="px-1 text-sm font-semibold">United States (FDA)</legend>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Field label="FDA class" required missing={flag("FDA class")} hint={hintFor("deviceClass")}>
          <div className="flex gap-2" role="radiogroup" aria-label="FDA class">
            {US_CLASSES.map((value) => (
              <button
                key={value}
                type="button"
                role="radio"
                aria-checked={us.deviceClass === value}
                disabled={disabled}
                onClick={() => set("deviceClass", value)}
                className={cn(
                  "h-9 w-12 rounded-md border text-sm font-medium transition-colors",
                  us.deviceClass === value ? "border-[var(--brand-600)] bg-[var(--brand-600)] text-white" : "border-[var(--border)] hover:bg-[var(--muted)]"
                )}
              >
                {value}
              </button>
            ))}
          </div>
        </Field>
        <Field label="Pathway" required missing={flag("FDA pathway")}>
          <ScopeSelect value={us.pathway ?? ""} disabled={disabled} placeholder="Select a pathway" onChange={(value) => set("pathway", (value || null) as UsScope["pathway"])}>
            {US_PATHWAYS.map((pathway) => (
              <SelectItem key={pathway} value={pathway}>
                {US_PATHWAY_LABEL[pathway]}
              </SelectItem>
            ))}
          </ScopeSelect>
        </Field>
        <Field label="Product code" required missing={flag("Product code")} hint={hintFor("productCode")} help="Three letters, from the FDA product classification database.">
          <Input value={us.productCode} disabled={disabled} maxLength={3} placeholder="MKZ" onChange={(e) => set("productCode", e.target.value.toUpperCase().replace(/[^A-Z]/g, ""))} />
        </Field>
        <Field label="Regulation number" required={us.pathway !== "de_novo"} missing={flag("Regulation number")} hint={hintFor("regulationNumber")} help="21 CFR section, e.g. 866.3390.">
          <Input value={us.regulationNumber} disabled={disabled} placeholder="866.3390" onChange={(e) => set("regulationNumber", e.target.value.replace(/^21\s*CFR\s*/i, "").replace(/[^\d.]/g, ""))} />
        </Field>
        <Field label="Use" help="Decides the Rx / OTC labelling statements checked.">
          <ScopeSelect value={us.useType ?? ""} disabled={disabled} placeholder="Prescription or OTC" onChange={(value) => set("useType", (value || null) as UsScope["useType"])}>
            {US_USE_TYPES.map((useType) => (
              <SelectItem key={useType} value={useType}>
                {US_USE_TYPE_LABEL[useType]}
              </SelectItem>
            ))}
          </ScopeSelect>
        </Field>
        <Field label="Submission number" hint={hintFor("submissionNumber")} help="Once FDA assigns it (K, DEN or P number).">
          <Input value={us.submissionNumber} disabled={disabled} placeholder="K261234" onChange={(e) => set("submissionNumber", e.target.value.toUpperCase().replace(/\s/g, ""))} />
        </Field>
        {us.pathway === "510k" && (
          <div className="space-y-2 sm:col-span-2" data-missing={flag("Predicate device") ? "true" : undefined}>
            <Label>
              Predicate device(s)<span className="ml-0.5 text-[var(--destructive)]">*</span>
            </Label>
            {predicates.map((predicate, index) => (
              <div key={index} className="grid grid-cols-1 gap-2 sm:grid-cols-[9rem_1fr_1fr_auto]" data-testid="dossier-scope-predicate">
                <Input
                  aria-label="Predicate 510(k) number"
                  value={predicate.submissionNumber}
                  disabled={disabled}
                  placeholder="K201234"
                  className={cn(flag("Predicate device") && index === 0 && "border-[var(--destructive)]")}
                  onChange={(e) => setPredicate(index, { submissionNumber: e.target.value.toUpperCase().replace(/\s/g, "") })}
                />
                <Input aria-label="Predicate device name" value={predicate.name} disabled={disabled} placeholder="Device name" onChange={(e) => setPredicate(index, { name: e.target.value })} />
                <Input aria-label="Predicate manufacturer" value={predicate.manufacturer} disabled={disabled} placeholder="Manufacturer" onChange={(e) => setPredicate(index, { manufacturer: e.target.value })} />
                <Button type="button" variant="ghost" size="icon" aria-label="Remove predicate" disabled={disabled || predicates.length === 1} onClick={() => set("predicates", predicates.filter((_, i) => i !== index))}>
                  <Trash2 className="size-4" aria-hidden />
                </Button>
              </div>
            ))}
            {flag("Predicate device") && <p className="text-xs text-[var(--destructive)]">Required to confirm the scope.</p>}
            {hintFor("predicate") && <HintLine hint={hintFor("predicate")!} />}
            <Button type="button" variant="outline" size="sm" disabled={disabled || predicates.length >= 10} onClick={() => set("predicates", [...predicates, { submissionNumber: "", name: "", manufacturer: "" }])}>
              <Plus className="size-4" aria-hidden />
              Add predicate
            </Button>
          </div>
        )}
        <div className="sm:col-span-2">
          <Field label="Indications for use" help="As on Form FDA 3881. The checks compare the 510(k) summary and labelling against it.">
            <textarea
              value={us.indicationsForUse}
              disabled={disabled}
              rows={4}
              onChange={(e) => set("indicationsForUse", e.target.value)}
              className="w-full rounded-md border border-[var(--border)] bg-[var(--background)] px-3 py-2 text-sm"
            />
          </Field>
        </div>
      </div>
    </fieldset>
  );
}
