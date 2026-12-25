"use client";

import { useId, useState } from "react";
import type { WorkspaceUser } from "@/lib/auth/workspace-user";
import type { PasswordStatus } from "@/lib/auth/password-status";
import { UserDirectoryProvider } from "@/providers/user-directory-provider";
import {
  AlertTriangle,
  BarChart3,
  FileText,
  Folder,
  FolderCheck,
  Gauge,
  LayoutGrid,
  ScrollText,
  Users,
  PanelLeftClose,
  PanelLeftOpen,
} from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";
import { roleLabel } from "@/lib/auth/roles";
import { DEFAULT_INACTIVITY_TIMEOUT_MINUTES } from "@/lib/auth/inactivity-timeout";
import { InactivityLogout } from "@/components/auth/inactivity-logout";
import { BrandLogo } from "@/components/brand/brand-logo";
import { ProductWalkthroughProvider } from "@/components/walkthrough/product-walkthrough";
import { getCustomerPack } from "@/lib/customers/packs";
import { QuotaCounter } from "@/components/layout/quota-counter";

function navWalkthroughTarget(href: string): string | undefined {
  switch (href) {
    case "/":
    case "/admin/reports":
      return "nav-reports";
    case "/vault":
      return "nav-vault";
    case "/dossiers":
      return "nav-dossiers";
    case "/templates":
      return "nav-templates";
    case "/insights":
      return "nav-insights";
    case "/admin/users":
      return "nav-users";
    default:
      return undefined;
  }
}

export function AppShell({
  user,
  initialUsers,
  passwordStatus,
  inactivityTimeoutMinutes = DEFAULT_INACTIVITY_TIMEOUT_MINUTES,
  children,
}: {
  user: WorkspaceUser;
  initialUsers: WorkspaceUser[];
  passwordStatus?: PasswordStatus;
  inactivityTimeoutMinutes?: number;
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const [collapsed, setCollapsed] = useState(true);
  const [showPasswordWarning, setShowPasswordWarning] = useState(
    !!passwordStatus?.warning
  );
  const mainId = useId();
  const { branding, insightsEnabled, documentTemplatesEnabled, dossiersEnabled } =
    getCustomerPack();
  const dossiersItems = dossiersEnabled
    ? [{ href: "/dossiers", label: "Dossiers", icon: FolderCheck }]
    : [];
  const documentVaultItem = {
    href: "/vault",
    label: "Document vault",
    icon: Folder,
  };
  const templatesItem = {
    href: "/templates",
    label: "Templates",
    icon: LayoutGrid,
  };

  const navItems =
    user.role === "admin"
      ? [
          { href: "/admin/reports", label: "Reports", icon: FileText },
          ...dossiersItems,
          documentVaultItem,
          { href: "/admin/users", label: "Users", icon: Users },
          { href: "/admin/limits", label: "Limits", icon: Gauge },
          { href: "/admin/prompts", label: "Prompts", icon: ScrollText },
        ]
      : [
          { href: "/", label: "Reports", icon: FileText },
          ...dossiersItems,
          ...(documentTemplatesEnabled && user.role === "engineer"
            ? [templatesItem]
            : []),
          documentVaultItem,
          ...(insightsEnabled
            ? [{ href: "/insights", label: "Insights", icon: BarChart3 }]
            : []),
        ];

  const isProfileActive =
    pathname === "/profile" || pathname.startsWith("/profile/");

  const dismissPasswordWarning = async () => {
    setShowPasswordWarning(false);
    await fetch("/api/auth-pw/dismiss-expiry-warning", { method: "POST" }).catch(
      () => undefined
    );
  };

  return (
    <UserDirectoryProvider initialUsers={initialUsers}>
    <ProductWalkthroughProvider role={user.role}>
      <InactivityLogout
        timeoutMinutes={inactivityTimeoutMinutes}
        userId={user.id}
      />
      <div className="flex h-dvh w-full overflow-hidden bg-[var(--background)]">
      <a
        href={`#${mainId}`}
        className="sr-only focus:not-sr-only focus:absolute focus:left-3 focus:top-3 focus:z-50 focus:rounded-md focus:bg-[var(--card)] focus:px-3 focus:py-2 focus:text-sm focus:shadow-sm focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--ring)]"
      >
        Skip to main content
      </a>
      <aside
        aria-label="Primary navigation"
        style={{ viewTransitionName: "app-sidebar" }}
        className={cn(
          "shrink-0 overflow-hidden border-r border-[var(--border)] bg-[var(--card)] flex flex-col transition-[width] duration-200 ease-in-out",
          !collapsed && "w-60",
          collapsed && branding.logoLayout === "wordmark" && "w-16",
          collapsed && branding.logoLayout !== "wordmark" && "w-14"
        )}
      >
        <div className="border-b border-[var(--border)]">
          <div
            className={cn(
              "flex items-center gap-3",
              collapsed
                ? cn(
                    "h-16 justify-center",
                    branding.logoLayout === "wordmark" ? "px-3" : "px-2"
                  )
                : "h-16 px-4"
            )}
          >
            {/* Circle mark only — the Convergent wordmark is too wide for this rail. */}
            <BrandLogo compact />
            {collapsed ? null : (
              <div className="flex min-w-0 flex-1 flex-col">
                <span className="truncate text-xs font-semibold leading-tight">
                  {branding.productNameShort}
                </span>
                <span className="truncate text-[10px] text-[var(--muted-foreground)]">
                  {branding.shellTagline}
                </span>
              </div>
            )}
          </div>

          <div
            className={cn(
              "pb-3",
              collapsed ? "px-2 flex justify-center" : "px-3"
            )}
          >
            <button
              type="button"
              aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
              aria-expanded={!collapsed}
              onClick={() => setCollapsed((c) => !c)}
              className={cn(
                "flex items-center gap-2 rounded-md text-sm font-medium text-[var(--muted-foreground)] hover:bg-[var(--secondary)] hover:text-[var(--foreground)] transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--ring)]",
                collapsed
                  ? "size-10 justify-center"
                  : "w-full px-3 py-2.5"
              )}
              title={collapsed ? "Expand sidebar" : "Collapse sidebar"}
            >
              {collapsed ? (
                <PanelLeftOpen className="size-5" />
              ) : (
                <>
                  <PanelLeftClose className="size-5" />
                  <span>Collapse</span>
                </>
              )}
            </button>
          </div>
        </div>

        <nav className="flex-1 py-4 px-3 space-y-1">
          {navItems.map((item) => {
            const isActive =
              item.href === "/"
                ? pathname === "/"
                : pathname === item.href || pathname.startsWith(`${item.href}/`);
            return (
              <Link
                key={item.href}
                href={item.href}
                prefetch={false}
                aria-label={collapsed ? item.label : undefined}
                aria-current={isActive ? "page" : undefined}
                title={collapsed ? item.label : undefined}
                data-walkthrough={navWalkthroughTarget(item.href)}
                className={cn(
                  "flex items-center gap-3 px-3 py-2 rounded-md text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--ring)]",
                  collapsed && "justify-center px-0",
                  isActive
                    ? "bg-[var(--brand-700)] text-white"
                    : "text-[var(--muted-foreground)] hover:bg-[var(--secondary)] hover:text-[var(--foreground)]"
                )}
              >
                <item.icon className="size-4 shrink-0" aria-hidden="true" />
                {!collapsed && item.label}
              </Link>
            );
          })}
        </nav>

        <QuotaCounter accountTier={user.accountTier ?? "standard"} collapsed={collapsed} />

        <div className="border-t border-[var(--border)] p-3">
          <Link
            href="/profile"
            prefetch={false}
            aria-label="Profile"
            aria-current={isProfileActive ? "page" : undefined}
            title={collapsed ? "Profile" : undefined}
            data-walkthrough="nav-profile"
            className={cn(
              "flex items-center gap-3 p-2 rounded-md transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--ring)]",
              collapsed && "justify-center p-1",
              isProfileActive
                ? "bg-[var(--brand-700)] text-white"
                : "bg-[var(--secondary)] hover:bg-[var(--secondary)]/80"
            )}
          >
            <div
              className={cn(
                "size-8 rounded-full flex items-center justify-center text-xs font-semibold shrink-0",
                isProfileActive
                  ? "bg-white/20 text-white"
                  : "bg-[var(--brand-600)] text-white"
              )}
            >
              {user.name
                .split(" ")
                .map((n) => n[0])
                .slice(0, 2)
                .join("")}
            </div>
            {!collapsed && (
              <div className="flex flex-col min-w-0 flex-1">
                <span className="text-xs font-medium truncate">{user.name}</span>
                <span
                  className={cn(
                    "text-[10px] truncate",
                    isProfileActive
                      ? "text-white/80"
                      : "text-[var(--muted-foreground)]"
                  )}
                >
                  {roleLabel(user.role)} · {user.email}
                </span>
              </div>
            )}
          </Link>
        </div>
      </aside>

      <main id={mainId} className="flex min-h-0 flex-1 flex-col overflow-hidden">
        {showPasswordWarning && passwordStatus ? (
          <div
            role="status"
            className="shrink-0 border-b border-amber-300 bg-amber-50 px-6 py-3 text-sm text-amber-950"
          >
            <div className="flex flex-wrap items-center gap-3">
              <AlertTriangle className="size-4 shrink-0" aria-hidden="true" />
              <p className="flex-1">
                Your password expires in {passwordStatus.daysRemaining}{" "}
                {passwordStatus.daysRemaining === 1 ? "day" : "days"}.
              </p>
              <Link
                href="/profile"
                className="font-medium text-amber-950 underline-offset-4 hover:underline"
              >
                Change password
              </Link>
              <button
                type="button"
                onClick={dismissPasswordWarning}
                className="text-amber-800 underline-offset-4 hover:text-amber-950 hover:underline"
              >
                Ignore
              </button>
            </div>
          </div>
        ) : null}
        <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
          {children}
        </div>
      </main>
      </div>
    </ProductWalkthroughProvider>
    </UserDirectoryProvider>
  );
}
