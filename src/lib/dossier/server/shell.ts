import { getPasswordPolicy } from "@/lib/auth/password-policy";
import { getPasswordStatusForUser } from "@/lib/auth/password-status";
import type { WorkspaceUser } from "@/lib/auth/workspace-user";
import { listWorkspaceUsers } from "@/lib/auth/workspace-users";

/** The data every AppShell page loads (same trio the vault and dashboard load). */
export async function loadShellData(user: WorkspaceUser) {
  const [workspaceUsers, passwordStatus, policy] = await Promise.all([
    listWorkspaceUsers(),
    getPasswordStatusForUser(user.id),
    getPasswordPolicy(),
  ]);
  return {
    workspaceUsers,
    passwordStatus,
    inactivityTimeoutMinutes: policy.inactivityTimeoutMinutes,
  };
}
