import Link from "next/link";
import { redirect } from "next/navigation";
import { ViewTransition } from "react";
import { AppShell } from "@/components/layout/app-shell";
import { DemandSupplyForecastView } from "@/components/templates/demand-supply-forecast-view";
import { getCurrentUser } from "@/lib/auth/session";
import { listWorkspaceUsers } from "@/lib/auth/workspace-users";
import { getPasswordStatusForUser } from "@/lib/auth/password-status";
import { getPasswordPolicy } from "@/lib/auth/password-policy";
import { buildDemandSupplyForecast } from "@/lib/supply-chain/demand-supply-forecast";

export const dynamic = "force-dynamic";

export default async function DemandSupplyForecastPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (user.role !== "engineer") redirect("/");

  const [workspaceUsers, passwordStatus, policy] = await Promise.all([
    listWorkspaceUsers(),
    getPasswordStatusForUser(user.id),
    getPasswordPolicy(),
  ]);

  return (
    <AppShell
      user={user}
      initialUsers={workspaceUsers}
      passwordStatus={passwordStatus}
      inactivityTimeoutMinutes={policy.inactivityTimeoutMinutes}
    >
      <ViewTransition
        enter={{ "nav-forward": "nav-forward", "nav-back": "nav-back", default: "none" }}
        exit={{ "nav-forward": "nav-forward", "nav-back": "nav-back", default: "none" }}
        default="none"
      >
        <div className="flex h-full flex-col">
          <div className="border-b border-[var(--border)] px-10 py-4">
            <Link
              href="/templates"
              className="text-sm text-[var(--muted-foreground)] hover:text-[var(--foreground)]"
            >
              Back to templates
            </Link>
          </div>
          <div className="flex-1 overflow-auto px-10 py-6">
            <DemandSupplyForecastView plan={buildDemandSupplyForecast()} />
          </div>
        </div>
      </ViewTransition>
    </AppShell>
  );
}
