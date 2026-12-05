import { createHash } from "node:crypto";
import { desc, eq } from "drizzle-orm";
import { db } from "@/db";
import { dossierAttestations } from "@/db/schema";
import type { DossierAttestationDto } from "@/lib/dossier/dto";

export function attestationDto(row: typeof dossierAttestations.$inferSelect): DossierAttestationDto {
  return {
    id: row.id,
    snapshotId: row.snapshotId,
    signerName: row.signerName,
    meaning: row.meaning,
    statement: row.statement,
    contentHash: row.contentHash,
    findingCounts: row.findingCounts,
    signedAt: row.signedAt.toISOString(),
  };
}

export async function loadAttestations(snapshotId: string): Promise<DossierAttestationDto[]> {
  const rows = await db
    .select()
    .from(dossierAttestations)
    .where(eq(dossierAttestations.snapshotId, snapshotId))
    .orderBy(desc(dossierAttestations.signedAt));
  return rows.map(attestationDto);
}

/**
 * What an attestation covers: the snapshot's files and every finding's
 * review state. Re-reviewing a finding after signing changes the hash, so
 * the attestation shows it no longer matches.
 */
export function attestationContentHash(input: { snapshotId: string; versionIds: string[]; findings: { id: string; state: string; reviewNote: string | null }[] }): string {
  const payload = JSON.stringify({
    snapshotId: input.snapshotId,
    versionIds: [...input.versionIds].sort(),
    findings: [...input.findings].sort((a, b) => a.id.localeCompare(b.id)).map((f) => [f.id, f.state, f.reviewNote ?? ""]),
  });
  return createHash("sha256").update(payload).digest("hex");
}
