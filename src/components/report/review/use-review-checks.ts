"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { normalizeCommentRecord } from "@/lib/comments/normalize";
import {
  reviewRunWaves,
  type ReviewCategory,
  type ReviewCheckDto,
  type ReviewFindingDto,
} from "@/lib/review/ui";
import type { CommentRecord, EvaluationRecord } from "@/types/report";
import {
  useReportComments,
  useReportData,
  useReportEvaluations,
} from "@/providers/report-provider";

/** Interval between batch status polls (ms). */
const POLL_INTERVAL = 2000;

type BatchProgress = {
  batchId: string;
  status: "pending" | "running" | "completed" | "failed";
  totalChecks: number;
  finishedChecks: number;
  pendingCheckIds: string[];
  completedCheckIds: string[];
  failedCheckIds: string[];
  skippedCheckIds: string[];
  progress: number;
  error?: string | null;
};

type BatchPollResponse = BatchProgress & {
  checks?: ReviewCheckDto[];
  findings?: ReviewFindingDto[];
  comments?: unknown[];
  evaluations?: EvaluationRecord[];
};

export function useReviewChecks() {
  const { report, workspaceMode } = useReportData();
  const { setComments } = useReportComments();
  const { setEvaluations, setReviewFindings } = useReportEvaluations();
  const [checks, setChecks] = useState<ReviewCheckDto[]>([]);
  const [findings, setFindings] = useState<ReviewFindingDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [runningCheckIds, setRunningCheckIds] = useState<string[]>([]);
  const [applyingFindingId, setApplyingFindingId] = useState<string | null>(
    null
  );

  // Track active batch for polling
  const [activeBatchId, setActiveBatchId] = useState<string | null>(null);
  const pollingRef = useRef(false);
  const pollTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pollFnRef = useRef<((batchId: string) => Promise<void>) | null>(null);

  const applySnapshot = useCallback(
    (data: {
      checks?: ReviewCheckDto[];
      findings?: ReviewFindingDto[];
      comments?: unknown[];
      evaluations?: EvaluationRecord[];
    }) => {
      if (data.checks) setChecks(data.checks);
      if (data.findings) {
        setFindings(data.findings);
        setReviewFindings(data.findings);
      }
      if (Array.isArray(data.comments)) {
        setComments(
          data.comments.map((row) =>
            normalizeCommentRecord(row as Record<string, unknown>)
          ) as CommentRecord[]
        );
      }
      if (Array.isArray(data.evaluations)) {
        setEvaluations(data.evaluations);
      }
    },
    [setComments, setEvaluations, setReviewFindings]
  );

  const refresh = useCallback(async () => {
    const res = await fetch(`/api/reports/${report.id}/review`);
    if (!res.ok) return;
    const data = (await res.json()) as {
      checks: ReviewCheckDto[];
      findings: ReviewFindingDto[];
    };
    applySnapshot(data);
  }, [applySnapshot, report.id]);

  // Poll batch status and apply updates
  const pollBatchStatus = useCallback(
    async (batchId: string) => {
      if (!pollingRef.current) return;

      try {
        const res = await fetch(
          `/api/reports/${report.id}/review/batch/${batchId}`
        );
        if (!res.ok) {
          // Batch not found or error — stop polling
          pollingRef.current = false;
          setActiveBatchId(null);
          setRunningCheckIds([]);
          return;
        }

        const data = (await res.json()) as BatchPollResponse;

        // Update running check IDs to reflect progress
        if (data.status === "pending" || data.status === "running") {
          // Calculate which checks are still pending
          const finished = new Set([
            ...data.completedCheckIds,
            ...data.failedCheckIds,
            ...data.skippedCheckIds,
          ]);
          // Update running IDs to only include checks that haven't finished
          const stillRunning = (data.pendingCheckIds ?? []).filter(
            (id) => !finished.has(id)
          );
          setRunningCheckIds(stillRunning);

          // Apply incremental snapshot for live progress updates
          if (data.checks || data.findings) {
            applySnapshot(data);
          }

          // Schedule next poll using ref to avoid closure issue
          if (pollingRef.current && pollFnRef.current) {
            pollTimeoutRef.current = setTimeout(() => {
              void pollFnRef.current?.(batchId);
            }, POLL_INTERVAL);
          }
        } else {
          // Batch completed or failed — apply final snapshot and stop polling
          pollingRef.current = false;
          setActiveBatchId(null);
          setRunningCheckIds([]);

          if (data.checks || data.findings) {
            applySnapshot(data);
          } else {
            // If no snapshot in response, refresh the full state
            await refresh();
          }

          if (data.status === "failed") {
            toast.error(data.error || "Review checks failed.");
          } else if (data.failedCheckIds && data.failedCheckIds.length > 0) {
            toast.error(`${data.failedCheckIds.length} review check(s) failed.`);
          }
        }
      } catch (err) {
        console.error("[review] poll error", err);
        // On network error, keep trying using ref
        if (pollingRef.current && pollFnRef.current) {
          pollTimeoutRef.current = setTimeout(() => {
            void pollFnRef.current?.(batchId);
          }, POLL_INTERVAL * 2);
        }
      }
    },
    [applySnapshot, refresh, report.id]
  );

  // Keep pollFnRef in sync with pollBatchStatus
  useEffect(() => {
    pollFnRef.current = pollBatchStatus;
  }, [pollBatchStatus]);

  // Start polling for a batch
  const startPolling = useCallback(
    (batchId: string, checkIds: string[]) => {
      // Clear any existing polling
      if (pollTimeoutRef.current) {
        clearTimeout(pollTimeoutRef.current);
        pollTimeoutRef.current = null;
      }

      pollingRef.current = true;
      setActiveBatchId(batchId);
      setRunningCheckIds(checkIds);

      // Start polling immediately
      void pollBatchStatus(batchId);
    },
    [pollBatchStatus]
  );

  // Stop polling
  const stopPolling = useCallback(() => {
    pollingRef.current = false;
    if (pollTimeoutRef.current) {
      clearTimeout(pollTimeoutRef.current);
      pollTimeoutRef.current = null;
    }
    setActiveBatchId(null);
  }, []);

  // Initial load: fetch review state and check for active batch
  useEffect(() => {
    let cancelled = false;

    async function loadInitialState() {
      // Load review snapshot
      const reviewRes = await fetch(`/api/reports/${report.id}/review`);
      if (cancelled) return;

      if (reviewRes.ok) {
        const data = (await reviewRes.json()) as {
          checks: ReviewCheckDto[];
          findings: ReviewFindingDto[];
        };
        applySnapshot(data);
        setLoading(false);
      }

      // Check for active batch (recovery on page load/refresh)
      const batchRes = await fetch(
        `/api/reports/${report.id}/review/batch/active`
      );
      if (cancelled) return;

      if (batchRes.ok) {
        const batchData = (await batchRes.json()) as {
          activeBatch: BatchProgress | null;
        };

        if (batchData.activeBatch) {
          // Resume polling for active batch
          const batch = batchData.activeBatch;
          const stillRunningCount = batch.totalChecks - batch.finishedChecks;
          if (stillRunningCount > 0) {
            // Calculate which check IDs are still pending
            const finished = new Set([
              ...batch.completedCheckIds,
              ...batch.failedCheckIds,
              ...batch.skippedCheckIds,
            ]);
            const stillRunningIds = (batch.pendingCheckIds ?? []).filter(
              (id) => !finished.has(id)
            );
            startPolling(batch.batchId, stillRunningIds);
          }
        }
      }
    }

    void loadInitialState();

    return () => {
      cancelled = true;
      stopPolling();
    };
  }, [applySnapshot, report.id, startPolling, stopPolling]);

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      if (pollTimeoutRef.current) {
        clearTimeout(pollTimeoutRef.current);
      }
    };
  }, []);

  const runChecks = useCallback(
    async (checkIds?: string[], category?: ReviewCategory) => {
      // Calculate which checks will run
      const waves = reviewRunWaves(checks, { checkIds, category });
      const ids = waves.flatMap((wave) => {
        if (wave.checkIds && wave.checkIds.length > 0) return wave.checkIds;
        return checks
          .filter((check) => check.kind === "run")
          .filter((check) =>
            wave.category ? check.category === wave.category : true
          )
          .map((check) => check.id);
      });
      if (ids.length === 0) return;

      // Use durable mode for all runs
      try {
        setRunningCheckIds(ids);

        const res = await fetch(`/api/reports/${report.id}/review/run`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            checkIds: ids,
            durable: true,
          }),
        });

        if (!res.ok) {
          const errBody = await res.json().catch(() => ({}));
          const message =
            typeof errBody.error === "string" ? errBody.error : "";
          if (
            res.status === 504 ||
            res.status === 408 ||
            /timed out/i.test(message)
          ) {
            toast.error(
              "Review checks timed out. Try Run on one category — Report, FDA, Citations, or Writing."
            );
            setRunningCheckIds([]);
            return;
          }
          toast.error(message || "Review checks failed. Please try again.");
          setRunningCheckIds([]);
          return;
        }

        const data = (await res.json()) as {
          batchId: string;
          mode: "workflow" | "inline";
          totalChecks: number;
          skippedChecks: number;
        };

        if (data.mode === "inline") {
          // Inline mode completed immediately — refresh and clear running state
          await refresh();
          setRunningCheckIds([]);
        } else {
          // Workflow mode — start polling
          startPolling(data.batchId, ids);
        }
      } catch (err) {
        console.error("[review] run error", err);
        toast.error("Review checks failed. Please try again.");
        setRunningCheckIds([]);
      }
    },
    [checks, refresh, report.id, startPolling]
  );

  const applyTrackedChange = useCallback(
    async (findingId: string): Promise<string | null> => {
      setApplyingFindingId(findingId);
      try {
        const res = await fetch(
          `/api/reports/${report.id}/review/findings/${encodeURIComponent(findingId)}/apply`,
          { method: "POST" }
        );
        const data = (await res.json().catch(() => ({}))) as {
          commentId?: string;
          finding?: ReviewFindingDto;
          comments?: unknown[];
          error?: string;
        };
        if (!res.ok) {
          toast.error(
            typeof data.error === "string"
              ? data.error
              : "Could not apply that suggestion."
          );
          return null;
        }
        if (Array.isArray(data.comments)) {
          setComments(
            data.comments.map((row) =>
              normalizeCommentRecord(row as Record<string, unknown>)
            ) as CommentRecord[]
          );
        }
        const nextCommentId =
          typeof data.commentId === "string" ? data.commentId : null;
        if (data.finding) {
          const updated = data.finding;
          setFindings((prev) =>
            prev.map((row) => (row.id === updated.id ? updated : row))
          );
          setReviewFindings((prev) => {
            const exists = prev.some((row) => row.id === updated.id);
            if (exists) {
              return prev.map((row) =>
                row.id === updated.id ? updated : row
              );
            }
            return [...prev, updated];
          });
        } else if (nextCommentId) {
          const patch = (row: ReviewFindingDto): ReviewFindingDto =>
            row.id === findingId
              ? { ...row, commentId: nextCommentId, kind: "fixable" }
              : row;
          setFindings((prev) => prev.map(patch));
          setReviewFindings((prev) => prev.map(patch));
        }
        return nextCommentId;
      } finally {
        setApplyingFindingId(null);
      }
    },
    [report.id, setComments, setReviewFindings]
  );

  const patchFinding = useCallback(
    async (findingId: string, status: "verified" | "dismissed") => {
      const livePrefix = "live:";
      if (findingId.startsWith(livePrefix)) {
        // Live criteria rows are evaluations, not stored findings: bypass the criterion.
        const evaluationId = findingId.slice(livePrefix.length);
        const res = await fetch(
          `/api/reports/${report.id}/evaluations/${encodeURIComponent(evaluationId)}`,
          {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ bypassed: true }),
          }
        );
        if (!res.ok) {
          toast.error("Could not update that finding.");
          return;
        }
        setEvaluations((prev) =>
          prev.map((row) =>
            row.id === evaluationId ? { ...row, bypassed: true } : row
          )
        );
      } else {
        const res = await fetch(
          `/api/reports/${report.id}/review/findings/${findingId}`,
          {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ status }),
          }
        );
        if (!res.ok) {
          toast.error("Could not update that finding.");
          return;
        }
        const data = (await res.json().catch(() => ({}))) as {
          dismissedCommentId?: string | null;
        };
        const dismissedCommentId = data.dismissedCommentId;
        if (dismissedCommentId) {
          setComments((prev) =>
            prev.map((row) =>
              row.id === dismissedCommentId ? { ...row, status: "dismissed" } : row
            )
          );
        }
      }
      setFindings((prev) => prev.filter((row) => row.id !== findingId));
      setReviewFindings((prev) => prev.filter((row) => row.id !== findingId));
      setChecks((prev) =>
        prev.map((check) => {
          const remaining = findings.filter(
            (row) => row.id !== findingId && row.checkId === check.id
          ).length;
          if (check.id !== findings.find((row) => row.id === findingId)?.checkId) {
            return check;
          }
          return {
            ...check,
            issueCount: remaining,
            status: remaining > 0 ? check.status : "clean",
          };
        })
      );
    },
    [findings, report.id, setComments, setEvaluations, setReviewFindings]
  );

  return {
    checks,
    findings,
    loading,
    runningCheckIds,
    applyingFindingId,
    canRun: workspaceMode !== "view",
    runChecks,
    patchFinding,
    applyTrackedChange,
    refresh,
    // Expose batch state for UI progress indicators
    activeBatchId,
  };
}
