import type { DossierAccessRole } from "@/db/schema";
import { isAdminRole, isReadOnlyRole, type UserRole } from "@/lib/auth/roles";

/**
 * Dossier access (R1, plan §9 open question 3): the owner and workspace
 * admins can edit; explicit grants give editor or viewer; QA (read-only
 * role) can view every dossier, matching its read-only view of reports.
 */

export type DossierAccessSubject = { id: string; role: UserRole };
export type DossierAccessTarget = { ownerId: string };

export type DossierPermission = "none" | "view" | "edit";

export function dossierPermission(
  user: DossierAccessSubject,
  dossier: DossierAccessTarget,
  grantRole: DossierAccessRole | null
): DossierPermission {
  if (dossier.ownerId === user.id || isAdminRole(user.role)) return "edit";
  if (grantRole === "editor" && !isReadOnlyRole(user.role)) return "edit";
  if (grantRole || isReadOnlyRole(user.role)) return "view";
  return "none";
}

export function canCreateDossier(user: DossierAccessSubject): boolean {
  return !isReadOnlyRole(user.role);
}
