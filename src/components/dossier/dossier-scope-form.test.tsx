// @vitest-environment jsdom

import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { toast } from "sonner";
import { describe, expect, it, vi } from "vitest";
import { EMPTY_DOSSIER_SCOPE } from "@/lib/dossier/scope";
import { DossierScopeForm } from "./dossier-scope-form";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
}));

vi.mock("sonner", () => ({
  toast: { error: vi.fn(), success: vi.fn(), message: vi.fn() },
}));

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
