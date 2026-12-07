"use client";

import { catalogueNames, FRAMEWORK_LABEL } from "@/lib/dossier/frameworks";
import { useState } from "react";
import Link from "next/link";
import { cn } from "@/lib/utils";
import { dossierHref, snapshotName, type DossierSnapshotDto } from "@/lib/dossier/dto";
import type { DossierMatrix, MatrixRow } from "@/lib/dossier/matrix";

type Filter = "gaps" | "all";

/** Requirement × document matrix for a snapshot. */
export function DossierMatrixView({ dossierId, data }: { dossierId: string; data: { snapshot: DossierSnapshotDto; matrix: DossierMatrix } | null }) {
  const [layer, setLayer] = useState<string | null>(null);
  const [filter, setFilter] = useState<Filter>("gaps");
  if (!data) {
    return (
      <div className="mx-auto max-w-3xl px-6 py-10 text-sm">
        <h2 className="text-base font-semibold">Requirement × document matrix</h2>
        <p className="mt-2 text-[var(--muted-foreground)]">
          The matrix shows which document carries the evidence for each regulatory requirement, and where a finding is open. It
          is built from a snapshot.{" "}
          <Link href={dossierHref(dossierId, "findings")} className="font-medium text-[var(--brand-600)] hover:underline">
            Run the checks
          </Link>{" "}
          first.
        </p>
      </div>
    );
  }
  const { matrix, snapshot } = data;
  const hasGap = (row: MatrixRow) => row.noEvidence || row.otherFindings > 0 || row.cells.some((c) => c.findings.length > 0);
  const rows = matrix.rows.filter((row) => (!layer || row.layer === layer) && (filter === "all" || hasGap(row)));
  const gapCount = matrix.rows.filter(hasGap).length;

  return (
    <div className="mx-auto max-w-[96rem] px-6 py-6" data-testid="dossier-matrix">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold">Requirement × document matrix</h2>
          <p className="mt-1 max-w-3xl text-sm text-[var(--muted-foreground)]">
            {matrix.rows.length} requirements of {catalogueNames(matrix.frameworks)} apply to this scope. A filled cell means the document is
            expected evidence (it fills a slot the requirement names); a red count is an open finding on that requirement in
            that document. From {snapshotName(snapshot)}.
          </p>
        </div>
        <div className="flex rounded-md border border-[var(--border)] p-0.5 text-xs" role="group" aria-label="Rows">
          {(
            [
              ["gaps", `With gaps (${gapCount})`],
              ["all", `All (${matrix.rows.length})`],
            ] as const
          ).map(([value, text]) => (
            <button
              key={value}
              type="button"
              aria-pressed={filter === value}
              onClick={() => setFilter(value)}
              className={cn(
                "rounded px-2.5 py-1",
                filter === value ? "bg-[var(--brand-600)] font-medium text-white" : "text-[var(--muted-foreground)] hover:text-[var(--foreground)]"
              )}
            >
              {text}
            </button>
          ))}
        </div>
      </div>
      <div className="mt-3 flex flex-wrap gap-1.5 text-xs">
        {[null, ...matrix.layers].map((value) => (
          <button
            key={value ?? "all"}
            type="button"
            aria-pressed={layer === value}
            onClick={() => setLayer(value)}
            className={cn(
              "rounded-full border px-2.5 py-0.5",
              layer === value ? "border-[var(--brand-600)] bg-[var(--brand-600)]/10 font-medium" : "border-[var(--border)] text-[var(--muted-foreground)]"
            )}
          >
            {value ?? "All layers"}
          </button>
        ))}
      </div>

      <div className="mt-4 max-h-[calc(100vh-17rem)] overflow-auto rounded-lg border border-[var(--border)] bg-[var(--card)]">
        <table className="w-full border-separate border-spacing-0 text-sm">
          <thead className="sticky top-0 z-10 bg-[var(--card)]">
            <tr>
              <th className="sticky left-0 z-20 min-w-[22rem] border-b border-[var(--border)] bg-[var(--card)] px-3 py-2 text-left text-xs font-medium text-[var(--muted-foreground)]">
                Requirement
              </th>
              {matrix.documents.map((doc) => (
                <th
                  key={doc.key}
                  className="h-32 min-w-9 border-b border-l border-[var(--border)] px-1 pb-2 align-bottom text-xs font-medium"
                  title={doc.title ?? undefined}
                >
                  <span className="inline-block whitespace-nowrap [writing-mode:vertical-rl] rotate-180">{doc.docNumber ?? "(no number)"}</span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={`${row.framework}:${row.id}`} data-row={row.id} data-framework={row.framework} className="group">
                <th className="sticky left-0 z-[5] border-b border-[var(--border)] bg-[var(--card)] px-3 py-1.5 text-left font-normal group-hover:bg-[var(--muted)]">
                  <span className="flex items-baseline gap-2">
                    <span className="w-24 shrink-0 font-mono text-xs text-[var(--muted-foreground)]">
                      {row.framework !== "ivdr" && <span className="mr-1 font-sans font-semibold">{FRAMEWORK_LABEL[row.framework]}</span>}
                      {row.id}
                    </span>
                    <span className="line-clamp-2 text-xs" title={`${row.sourceRef}: ${row.requirement}`}>
                      {row.requirement}
                    </span>
                  </span>
                  {(row.noEvidence || row.otherFindings > 0 || row.applicability === "conditional") && (
                    <span className="mt-0.5 block pl-[6.5rem] text-[11px]">
                      {row.noEvidence && <span className="text-[var(--destructive)]">No document carries this ({row.expectedDocument}). </span>}
                      {row.otherFindings > 0 && <span className="text-red-700">{row.otherFindings} finding(s) not tied to one document. </span>}
                      {row.applicability === "conditional" && <span className="text-[var(--muted-foreground)]">Applies if the condition holds.</span>}
                    </span>
                  )}
                </th>
                {row.cells.map((cell, index) => (
                  <td
                    key={matrix.documents[index]!.key}
                    className="border-b border-l border-[var(--border)] p-0 text-center group-hover:bg-[var(--muted)]/60"
                    title={
                      cell.findings.length
                        ? cell.findings.map((f) => `${f.checkId}: ${f.title}`).join("\n")
                        : cell.evidence
                          ? `${matrix.documents[index]!.docNumber} is expected evidence`
                          : undefined
                    }
                  >
                    {cell.findings.length > 0 ? (
                      <Link
                        href={`${dossierHref(dossierId, "findings")}?check=${cell.findings[0]!.checkId}`}
                        className="mx-auto flex size-6 items-center justify-center rounded-full bg-red-600 text-[11px] font-semibold text-white"
                        data-cell="finding"
                      >
                        {cell.findings.length}
                      </Link>
                    ) : cell.evidence ? (
                      <span className="mx-auto block size-3 rounded-[3px] bg-[var(--brand-600)]/70" data-cell="evidence" />
                    ) : null}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
        {rows.length === 0 && <p className="p-6 text-center text-sm text-[var(--muted-foreground)]">No requirement matches.</p>}
      </div>
    </div>
  );
}
