import { and, desc, eq } from "drizzle-orm";
import { db } from "@/db";
import { dossierAttestations, dossierFindings, dossierSnapshots, type DossierRow } from "@/db/schema";
import { auditActorFromUser, recordAuditEvent } from "@/lib/audit";
import { verifyPasswordForSigning } from "@/lib/audit/verify-password-for-signing";
import type { WorkspaceUser } from "@/lib/auth/workspace-user";
import { snapshotName, type DossierAttestationDto } from "@/lib/dossier/dto";
import { attestationContentHash, attestationDto } from "@/lib/dossier/server/attestations";

export type AttestResult =
  | { ok: true; attestation: DossierAttestationDto }
  | { ok: false; status: 400 | 403 | 404 | 409; error: string };

/**
 * "Reviewed" attestation on the latest snapshot. The signer re-enters their
 * password; the statement records how many findings had a decision at the
 * time, and the content hash pins the files and review states attested.
 */
export async function attestSnapshot(input: {
  user: WorkspaceUser;
  dossier: DossierRow;
  snapshotId: string;
  password: string;
}): Promise<AttestResult> {
  const { user, dossier, snapshotId } = input;
  const auth = await verifyPasswordForSigning(user.id, input.password);
  if (!auth.ok) return { ok: false, status: 403, error: auth.error };

  const [latest] = await db
    .select()
    .from(dossierSnapshots)
    .where(and(eq(dossierSnapshots.dossierId, dossier.id), eq(dossierSnapshots.status, "complete")))
    .orderBy(desc(dossierSnapshots.seq))
    .limit(1);
  if (!latest) return { ok: false, status: 404, error: "No snapshot to attest." };
  if (latest.id !== snapshotId) return { ok: false, status: 409, error: "Only the latest snapshot can be attested." };

  const findings = await db
    .select({ id: dossierFindings.id, state: dossierFindings.state, reviewNote: dossierFindings.reviewNote })
    .from(dossierFindings)
    .where(eq(dossierFindings.snapshotId, latest.id));
  const counts = { total: findings.length, open: 0, confirmed: 0, rejected: 0, accepted_risk: 0 };
  for (const finding of findings) counts[finding.state] += 1;
  const name = snapshotName(latest);
  const statement =
    `I reviewed ${name} (${latest.versionIds.length} files): ${counts.total} findings, ` +
    `${counts.confirmed} confirmed, ${counts.rejected} rejected with a reason, ${counts.accepted_risk} with the risk accepted` +
    (counts.open > 0 ? `, ${counts.open} not yet reviewed.` : ". Every finding has a decision.");
  const contentHash = attestationContentHash({ snapshotId: latest.id, versionIds: latest.versionIds, findings });

  const event = await recordAuditEvent({
    actor: auditActorFromUser(user),
    action: "dossier_snapshot_attested",
    entityType: "dossier",
    entityId: dossier.id,
    summary: `${name} attested as reviewed by ${user.name}`,
    newValue: { snapshotId: latest.id, statement, contentHash, counts },
    metadata: { snapshotId: latest.id, authMethod: "password" },
  });
  const [row] = await db
    .insert(dossierAttestations)
    .values({
      dossierId: dossier.id,
      snapshotId: latest.id,
      signerId: user.id,
      signerName: user.name,
      statement,
      contentHash,
      findingCounts: counts,
      auditEventId: event!.id,
    })
    .returning();
  return { ok: true, attestation: attestationDto(row!) };
}

/** Whether the snapshot's review states still match what was attested. */
export async function attestationStillMatches(attestation: DossierAttestationDto, snapshot: { id: string; versionIds: string[] }): Promise<boolean> {
  const findings = await db
    .select({ id: dossierFindings.id, state: dossierFindings.state, reviewNote: dossierFindings.reviewNote })
    .from(dossierFindings)
    .where(eq(dossierFindings.snapshotId, snapshot.id));
  return attestationContentHash({ snapshotId: snapshot.id, versionIds: snapshot.versionIds, findings }) === attestation.contentHash;
}
