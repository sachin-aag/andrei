// @vitest-environment jsdom

import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactNode } from "react";
import { toast } from "sonner";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { DossierScopeForm } from "@/components/dossier/dossier-scope-form";
import { dossierHref } from "@/lib/dossier/dto";
import { dossierScopeSchema, EMPTY_DOSSIER_SCOPE, type DossierScope } from "@/lib/dossier/scope";

const push = vi.fn();
const refresh = vi.fn();
const flush = vi.fn(async () => {});
const markPersisted = vi.fn();

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push, refresh, prefetch: vi.fn() }),
}));

vi.mock("next/link", () => ({
  default: function MockLink({
    children,
    href,
    ...rest
  }: {
    children: ReactNode;
    href: string;
  }) {
    return (
      <a href={href} {...rest}>
        {children}
      </a>
    );
  },
}));

vi.mock("sonner", () => ({
  toast: {
    error: vi.fn(),
    success: vi.fn(),
    message: vi.fn(),
  },
}));

vi.mock("@/hooks/use-auto-save", () => ({
  useAutoSave: () => ({
    status: "idle",
    lastSavedAt: null,
    flush,
    markPersisted,
  }),
}));

vi.mock("@/components/ui/select", () => ({
  Select: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  SelectTrigger: ({ children, ...rest }: { children: ReactNode }) => (
    <button type="button" {...rest}>
      {children}
    </button>
  ),
  SelectValue: ({ placeholder }: { placeholder?: string }) => <span>{placeholder}</span>,
  SelectContent: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  SelectItem: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  SelectGroup: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  SelectLabel: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  SelectSeparator: () => <hr />,
}));

const CONFIRMED_AT = "2026-12-10T12:00:00.000Z";
const DOSSIER_ID = "dossier-scope-form";

const CONFIRMABLE_EU_SCOPE: DossierScope = dossierScopeSchema.parse({
  manufacturerName: "Neckar Diagnostics GmbH",
  basicUdiDis: ["TEST-BUDI-NDX-CTNG-01"],
  deviceClass: "C",
  classificationRule: "Annex VIII, Rule 3(a)",
  nbNumber: "9999",
  nbName: "TÜV",
});

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function deferredConfirm() {
  let resolve!: (value: Response) => void;
  const promise = new Promise<Response>((next) => {
    resolve = next;
  });
  return {
    promise,
    settle: () =>
      resolve(
        jsonResponse({
          confirmedAt: CONFIRMED_AT,
          scope: CONFIRMABLE_EU_SCOPE,
        })
      ),
  };
}

function renderForm(overrides: { initialConfirmedAt?: string | null; fileCount?: number } = {}) {
  return render(
    <DossierScopeForm
      dossierId={DOSSIER_ID}
      canEdit
      initialScope={CONFIRMABLE_EU_SCOPE}
      initialConfirmedAt={overrides.initialConfirmedAt ?? null}
      fileCount={overrides.fileCount ?? 0}
    />
  );
}

describe("DossierScopeForm layout", () => {
  it("keeps the confirm bar out of the scrolling pane so it cannot cover the form", () => {
    render(
      <DossierScopeForm
        dossierId="d1"
        canEdit
        initialScope={EMPTY_DOSSIER_SCOPE}
        initialConfirmedAt={null}
        fileCount={0}
      />
    );

    const footer = screen.getByTestId("dossier-scope-footer");
    const scroller = screen.getByTestId("dossier-scope-scroll");

    expect(footer).toHaveClass("shrink-0");
    expect(footer).not.toHaveClass("sticky");
    expect(scroller).toHaveClass("overflow-auto");
    expect(scroller.contains(footer)).toBe(false);
    expect(screen.getByRole("button", { name: "Confirm scope" })).toBeVisible();
  });

  it("names missing fields in the footer instead of a toast over Confirm", async () => {
    const user = userEvent.setup();
    HTMLElement.prototype.scrollIntoView = vi.fn();
    render(
      <DossierScopeForm
        dossierId="d1"
        canEdit
        initialScope={EMPTY_DOSSIER_SCOPE}
        initialConfirmedAt={null}
        fileCount={0}
      />
    );

    await user.click(screen.getByRole("button", { name: "Confirm scope" }));

    expect(toast.error).not.toHaveBeenCalled();
    const missing = screen.getByTestId("dossier-scope-missing");
    expect(missing).toHaveTextContent("To confirm, fill in:");
    expect(missing).toHaveClass("text-[var(--destructive)]");
    await new Promise((resolve) => requestAnimationFrame(() => resolve(undefined)));
  });
});

describe("DossierScopeForm confirm navigation", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    if (typeof HTMLElement.prototype.scrollIntoView !== "function") {
      HTMLElement.prototype.scrollIntoView = vi.fn();
    }
  });

  it("takes a first confirm with no files to Documents", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        jsonResponse({
          confirmedAt: CONFIRMED_AT,
          scope: CONFIRMABLE_EU_SCOPE,
        })
      )
    );
    renderForm();
    fireEvent.click(screen.getByRole("button", { name: "Confirm scope" }));
    await waitFor(() => {
      expect(push).toHaveBeenCalledWith(dossierHref(DOSSIER_ID, "documents"));
    });
  });

  it("stays on Scope when confirming an already-onboarded dossier", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        jsonResponse({
          confirmedAt: CONFIRMED_AT,
          scope: CONFIRMABLE_EU_SCOPE,
        })
      )
    );
    renderForm({ initialConfirmedAt: CONFIRMED_AT });
    fireEvent.click(screen.getByRole("button", { name: "Confirm scope" }));
    await waitFor(() => {
      expect(markPersisted).toHaveBeenCalled();
    });
    expect(push).not.toHaveBeenCalled();
    expect(screen.getByTestId("dossier-scope-status")).toHaveTextContent("Confirmed");
  });

  it("does not navigate when the engineer types during a re-confirm", async () => {
    const confirm = deferredConfirm();
    vi.stubGlobal(
      "fetch",
      vi.fn(() => confirm.promise)
    );
    renderForm({ initialConfirmedAt: CONFIRMED_AT });
    // fireEvent, not userEvent: userEvent.click waits for the pending confirm fetch.
    fireEvent.click(screen.getByRole("button", { name: "Confirm scope" }));
    fireEvent.change(screen.getByLabelText("Notified body name"), { target: { value: "TÜV SÜD" } });
    confirm.settle();
    await waitFor(() => {
      expect(screen.getByTestId("dossier-scope-status")).toHaveTextContent("Not confirmed");
    });
    expect(push).not.toHaveBeenCalled();
  });

  it("does not navigate a first confirm when an in-flight edit lands before the tab switch", async () => {
    const confirm = deferredConfirm();
    vi.stubGlobal(
      "fetch",
      vi.fn(() => confirm.promise)
    );
    renderForm();
    fireEvent.click(screen.getByRole("button", { name: "Confirm scope" }));
    fireEvent.change(screen.getByLabelText("Notified body name"), { target: { value: "TÜV SÜD" } });
    confirm.settle();
    await waitFor(() => {
      expect(screen.getByTestId("dossier-scope-status")).toHaveTextContent("Not confirmed");
    });
    expect(push).not.toHaveBeenCalled();
  });
});
