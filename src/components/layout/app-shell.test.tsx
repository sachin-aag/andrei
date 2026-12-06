// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from "vitest";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ImgHTMLAttributes, ReactNode } from "react";
import type { WorkspaceUser } from "@/lib/auth/workspace-user";

vi.mock("next/navigation", () => ({
  usePathname: () => "/",
}));

vi.mock("next/link", () => ({
  default: function MockLink({
    children,
    href,
    prefetch,
    ...rest
  }: {
    children: ReactNode;
    href: string;
    prefetch?: boolean;
  }) {
    return (
      <a
        href={href}
        data-prefetch={prefetch === false ? "false" : "true"}
        {...rest}
      >
        {children}
      </a>
    );
  },
}));

vi.mock("next/image", () => ({
  default: function MockImage({
    src,
    alt,
    width,
    height,
  }: ImgHTMLAttributes<HTMLImageElement> & { src: string }) {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img src={src} alt={alt} width={width} height={height} />
    );
  },
}));

vi.mock("@/components/auth/inactivity-logout", () => ({
  InactivityLogout: () => null,
}));

vi.mock("@/providers/user-directory-provider", () => ({
  UserDirectoryProvider: ({ children }: { children: ReactNode }) => children,
}));

vi.mock("@/components/walkthrough/product-walkthrough", () => ({
  ProductWalkthroughProvider: ({ children }: { children: ReactNode }) => children,
  useProductWalkthrough: () => ({ restart: () => undefined, canReplay: false }),
}));

import { AppShell } from "./app-shell";

const engineer: WorkspaceUser = {
  id: "u1",
  name: "Test Engineer",
  email: "test.engineer@example.com",
  role: "engineer",
  title: "Engineer",
};

const admin: WorkspaceUser = {
  id: "u-admin",
  name: "Test Admin",
  email: "test.admin@example.com",
  role: "admin",
  title: "Admin",
};

function primaryNavHrefs() {
  const nav = screen.getByRole("complementary", { name: "Primary navigation" });
  return within(nav)
    .getAllByRole("link")
    .map((link) => link.getAttribute("href"))
    .filter((href) => href !== "/profile");
}

function setCustomer(id: "demo" | "mj" | "convergent") {
  vi.stubEnv("ANDREI_CUSTOMER", id);
  vi.stubEnv("NEXT_PUBLIC_ANDREI_CUSTOMER", id);
  vi.stubEnv("ANDREI_VERCEL_DEPLOY_SCOPE", id);
}

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("AppShell brand chrome", () => {
  it("keeps the Convergent circular mark inside the rail when expanded", async () => {
    setCustomer("convergent");
    const user = userEvent.setup();
    render(
      <AppShell user={engineer} initialUsers={[engineer]}>
        <div>main</div>
      </AppShell>
    );

    const collapsedLogo = screen.getByRole("img", {
      name: "Convergent Dental logo",
    });
    expect(collapsedLogo).toHaveAttribute("src", "/logo-convergent-mark.svg");

    await user.click(screen.getByRole("button", { name: "Expand sidebar" }));

    const expandedLogo = screen.getByRole("img", {
      name: "Convergent Dental logo",
    });
    expect(expandedLogo).toHaveAttribute("src", "/logo-convergent-mark.svg");
    expect(expandedLogo).not.toHaveAttribute("src", "/logo-convergent.png");
    expect(screen.getByText("Convergent")).toBeInTheDocument();
    expect(screen.getByText("Design Verification")).toBeInTheDocument();
    expect(screen.queryByRole("img", { name: "Convergent Dental logo" })).toHaveAttribute(
      "width",
      "40"
    );
    expect(
      screen.queryByRole("link", { name: "Statistical Analysis" })
    ).not.toBeInTheDocument();
  });

  it("does not show a Statistical Analysis nav item in the demo engineer nav", () => {
    setCustomer("demo");
    render(
      <AppShell user={engineer} initialUsers={[engineer]}>
        <div>main</div>
      </AppShell>
    );
    expect(
      screen.queryByRole("link", { name: "Statistical Analysis" })
    ).not.toBeInTheDocument();
  });
});

describe("AppShell primary navigation", () => {
  it("places Document vault under Reports and keeps Insights on demo", () => {
    setCustomer("demo");
    render(
      <AppShell user={engineer} initialUsers={[engineer]}>
        <div>main</div>
      </AppShell>
    );
    expect(primaryNavHrefs()).toEqual(["/", "/dossiers", "/templates", "/vault", "/insights"]);
    expect(screen.getByRole("link", { name: "Dossiers" })).toHaveAttribute(
      "data-walkthrough",
      "nav-dossiers"
    );
    expect(
      screen.getByRole("link", { name: "Templates" })
    ).toHaveAttribute("data-walkthrough", "nav-templates");
    expect(
      screen.getByRole("link", { name: "Document vault" })
    ).toHaveAttribute("data-walkthrough", "nav-vault");
    expect(screen.getByRole("link", { name: "Insights" })).toHaveAttribute(
      "data-walkthrough",
      "nav-insights"
    );
  });

  it("hides Insights on MJ and keeps Document vault under Reports", () => {
    setCustomer("mj");
    render(
      <AppShell user={engineer} initialUsers={[engineer]}>
        <div>main</div>
      </AppShell>
    );
    expect(primaryNavHrefs()).toEqual(["/", "/vault"]);
    expect(screen.queryByRole("link", { name: "Insights" })).not.toBeInTheDocument();
  });

  it("hides Insights on Convergent and keeps Document vault under Reports", () => {
    setCustomer("convergent");
    render(
      <AppShell user={engineer} initialUsers={[engineer]}>
        <div>main</div>
      </AppShell>
    );
    expect(primaryNavHrefs()).toEqual(["/", "/vault"]);
    expect(screen.queryByRole("link", { name: "Insights" })).not.toBeInTheDocument();
  });

  it("places Document vault under Reports in the admin nav", () => {
    setCustomer("demo");
    render(
      <AppShell user={admin} initialUsers={[admin]}>
        <div>main</div>
      </AppShell>
    );
    expect(primaryNavHrefs()).toEqual([
      "/admin/reports",
      "/dossiers",
      "/vault",
      "/admin/users",
      "/admin/limits",
      "/admin/prompts",
    ]);
    expect(screen.queryByRole("link", { name: "Insights" })).not.toBeInTheDocument();
  });

  it("does not prefetch sidebar routes", () => {
    setCustomer("mj");
    render(
      <AppShell user={engineer} initialUsers={[engineer]}>
        <div>main</div>
      </AppShell>
    );
    const nav = screen.getByRole("complementary", { name: "Primary navigation" });
    for (const link of within(nav).getAllByRole("link")) {
      expect(link).toHaveAttribute("data-prefetch", "false");
    }
  });
});

describe("AppShell password expiry warning", () => {
  const warningStatus = {
    expiresAt: "2026-10-21T00:00:00.000Z",
    daysRemaining: 4,
    expired: false,
    warning: true,
  };

  it("uses dark amber text on a light banner", () => {
    render(
      <AppShell
        user={engineer}
        initialUsers={[engineer]}
        passwordStatus={warningStatus}
      >
        <div>main</div>
      </AppShell>
    );

    const banner = screen.getByRole("status");
    expect(banner).toHaveTextContent("Your password expires in 4 days.");
    expect(banner).toHaveClass("bg-amber-50", "text-amber-950");
    expect(banner).not.toHaveClass("text-amber-100");
    expect(banner).not.toHaveClass("text-amber-50");
    expect(screen.getByRole("link", { name: "Change password" })).toHaveClass(
      "text-amber-950"
    );
    expect(screen.getByRole("button", { name: "Ignore" })).toHaveClass(
      "text-amber-800"
    );
  });

  it("keeps page content in a shrinking pane so the banner cannot clip the bottom", () => {
    render(
      <AppShell
        user={engineer}
        initialUsers={[engineer]}
        passwordStatus={warningStatus}
      >
        <div data-testid="shell-child">main</div>
      </AppShell>
    );

    const child = screen.getByTestId("shell-child");
    expect(child.parentElement).toHaveClass(
      "min-h-0",
      "flex-1",
      "overflow-hidden"
    );
    expect(child.closest(".h-dvh")).not.toBeNull();
    expect(child.closest(".h-screen")).toBeNull();
  });

  it("hides the warning after Ignore", async () => {
    const user = userEvent.setup();
    const fetchMock = vi.fn().mockResolvedValue({ ok: true });
    vi.stubGlobal("fetch", fetchMock);

    render(
      <AppShell
        user={engineer}
        initialUsers={[engineer]}
        passwordStatus={warningStatus}
      >
        <div>main</div>
      </AppShell>
    );

    await user.click(screen.getByRole("button", { name: "Ignore" }));
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/auth-pw/dismiss-expiry-warning",
      { method: "POST" }
    );
  });
});
