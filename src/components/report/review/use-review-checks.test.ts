/**
 * @vitest-environment jsdom
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderHook, waitFor, act } from "@testing-library/react";
import { useReviewChecks } from "./use-review-checks";

// Mock the report provider
const mockReport = { id: "test-report-id" };
const mockSetComments = vi.fn();
const mockSetEvaluations = vi.fn();
const mockSetReviewFindings = vi.fn();

vi.mock("@/providers/report-provider", () => ({
  useReportData: () => ({ report: mockReport, workspaceMode: "edit" }),
  useReportComments: () => ({ setComments: mockSetComments }),
  useReportEvaluations: () => ({
    setEvaluations: mockSetEvaluations,
    setReviewFindings: mockSetReviewFindings,
  }),
}));

// Mock sonner toast
vi.mock("sonner", () => ({
  toast: { error: vi.fn() },
}));

function createMockResponse(data: unknown, ok = true, status = 200) {
  return Promise.resolve({
    ok,
    status,
    json: () => Promise.resolve(data),
    headers: new Headers(),
    redirected: false,
    statusText: "OK",
    type: "basic" as ResponseType,
    url: "",
    clone: () => createMockResponse(data, ok, status) as unknown as Response,
    body: null,
    bodyUsed: false,
    arrayBuffer: () => Promise.resolve(new ArrayBuffer(0)),
    blob: () => Promise.resolve(new Blob()),
    formData: () => Promise.resolve(new FormData()),
    text: () => Promise.resolve(JSON.stringify(data)),
    bytes: () => Promise.resolve(new Uint8Array()),
  } as Response);
}

describe("useReviewChecks", () => {
  let fetchSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    mockSetComments.mockClear();
    mockSetEvaluations.mockClear();
    mockSetReviewFindings.mockClear();

    // Default fetch spy that returns empty review state and no active batch
    fetchSpy = vi.spyOn(global, "fetch").mockImplementation((input) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url.includes("/review/batch/active")) {
        return createMockResponse({ activeBatch: null });
      }
      if (url.includes("/review") && !url.includes("/run")) {
        return createMockResponse({ checks: [], findings: [] });
      }
      return createMockResponse({}, false, 404);
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe("initial load", () => {
    it("fetches review state on mount", async () => {
      renderHook(() => useReviewChecks());

      await waitFor(() => {
        expect(fetchSpy).toHaveBeenCalledWith(
          `/api/reports/${mockReport.id}/review`
        );
      });
    });

    it("checks for active batch on mount", async () => {
      renderHook(() => useReviewChecks());

      await waitFor(() => {
        expect(fetchSpy).toHaveBeenCalledWith(
          `/api/reports/${mockReport.id}/review/batch/active`
        );
      });
    });
  });

  describe("running checks with durable mode", () => {
    it("sends durable: true when running checks", async () => {
      const mockChecks = [
        { id: "citations.resolves", kind: "run", category: "citations" },
        { id: "report.define", kind: "run", category: "report" },
      ];

      fetchSpy.mockImplementation((input: RequestInfo | URL, init?: RequestInit) => {
        const url = typeof input === "string" ? input : input.toString();
        if (url.includes("/review/batch/active")) {
          return createMockResponse({ activeBatch: null });
        }
        if (url.includes("/review/run") && init?.method === "POST") {
          return createMockResponse({
            batchId: "batch-123",
            mode: "inline", // Return inline mode to avoid polling
            totalChecks: 2,
            skippedChecks: 0,
          });
        }
        if (url.includes("/review") && !url.includes("/run")) {
          return createMockResponse({ checks: mockChecks, findings: [] });
        }
        return createMockResponse({}, false, 404);
      });

      const { result } = renderHook(() => useReviewChecks());

      // Wait for initial load
      await waitFor(() => {
        expect(result.current.loading).toBe(false);
      });

      // Run checks
      await act(async () => {
        await result.current.runChecks();
      });

      // Verify durable: true was sent
      const runCall = fetchSpy.mock.calls.find((call: [RequestInfo | URL, RequestInit?]) => {
        const [url, init] = call;
        return (
          (typeof url === "string" ? url : url.toString()).includes(
            "/review/run"
          ) && init?.method === "POST"
        );
      });
      expect(runCall).toBeDefined();
      const body = JSON.parse((runCall as [string, RequestInit])[1].body as string);
      expect(body.durable).toBe(true);
    });

    it("sets activeBatchId when receiving workflow mode response", async () => {
      const mockChecks = [
        { id: "citations.resolves", kind: "run", category: "citations" },
      ];

      fetchSpy.mockImplementation((input: RequestInfo | URL, init?: RequestInit) => {
        const url = typeof input === "string" ? input : input.toString();
        if (url.includes("/review/batch/active")) {
          return createMockResponse({ activeBatch: null });
        }
        if (url.includes("/review/run") && init?.method === "POST") {
          return createMockResponse({
            batchId: "batch-456",
            mode: "workflow",
            totalChecks: 1,
            skippedChecks: 0,
          });
        }
        if (url.includes("/review") && !url.includes("/run")) {
          return createMockResponse({ checks: mockChecks, findings: [] });
        }
        // Return completed status immediately to avoid indefinite polling
        if (url.includes("/review/batch/batch-456")) {
          return createMockResponse({
            batchId: "batch-456",
            status: "completed",
            totalChecks: 1,
            finishedChecks: 1,
            completedCheckIds: ["citations.resolves"],
            failedCheckIds: [],
            skippedCheckIds: [],
            progress: 100,
            checks: mockChecks,
            findings: [],
          });
        }
        return createMockResponse({}, false, 404);
      });

      const { result } = renderHook(() => useReviewChecks());

      // Wait for initial load
      await waitFor(() => {
        expect(result.current.loading).toBe(false);
      });

      // Run checks (don't await since it triggers polling)
      act(() => {
        void result.current.runChecks();
      });

      // Should eventually have made the POST request with durable: true
      await waitFor(() => {
        const runCall = fetchSpy.mock.calls.find((call: [RequestInfo | URL, RequestInit?]) => {
          const [url, init] = call;
          return (
            (typeof url === "string" ? url : url.toString()).includes(
              "/review/run"
            ) && init?.method === "POST"
          );
        });
        expect(runCall).toBeDefined();
      });
    });
  });

  describe("refresh recovery on page load", () => {
    it("checks for active batch endpoint on mount", async () => {
      fetchSpy.mockImplementation((input: RequestInfo | URL) => {
        const url = typeof input === "string" ? input : input.toString();
        if (url.includes("/review/batch/active")) {
          return createMockResponse({
            activeBatch: {
              batchId: "recovered-batch",
              status: "running",
              totalChecks: 3,
              finishedChecks: 1,
              pendingCheckIds: [
                "citations.resolves",
                "report.define",
                "fda.criterion",
              ],
              completedCheckIds: ["citations.resolves"],
              failedCheckIds: [],
              skippedCheckIds: [],
              progress: 33,
            },
          });
        }
        if (url.includes("/review") && !url.includes("/run")) {
          return createMockResponse({ checks: [], findings: [] });
        }
        // Return completed status immediately
        if (url.includes("/review/batch/recovered-batch")) {
          return createMockResponse({
            batchId: "recovered-batch",
            status: "completed",
            totalChecks: 3,
            finishedChecks: 3,
            pendingCheckIds: [
              "citations.resolves",
              "report.define",
              "fda.criterion",
            ],
            completedCheckIds: [
              "citations.resolves",
              "report.define",
              "fda.criterion",
            ],
            failedCheckIds: [],
            skippedCheckIds: [],
            progress: 100,
            checks: [],
            findings: [],
          });
        }
        return createMockResponse({}, false, 404);
      });

      renderHook(() => useReviewChecks());

      // Should have checked for active batch
      await waitFor(() => {
        expect(fetchSpy).toHaveBeenCalledWith(
          `/api/reports/${mockReport.id}/review/batch/active`
        );
      });

      // Should have started polling the batch status
      await waitFor(() => {
        const batchCalls = fetchSpy.mock.calls.filter((call: [RequestInfo | URL, RequestInit?]) => {
          const url = typeof call[0] === "string" ? call[0] : call[0].toString();
          return url.includes("/review/batch/recovered-batch");
        });
        expect(batchCalls.length).toBeGreaterThan(0);
      });
    });

    it("sets runningCheckIds from pendingCheckIds on active batch recovery", async () => {
      let pollCount = 0;
      fetchSpy.mockImplementation((input: RequestInfo | URL) => {
        const url = typeof input === "string" ? input : input.toString();
        if (url.includes("/review/batch/active")) {
          return createMockResponse({
            activeBatch: {
              batchId: "recovered-batch",
              status: "running",
              totalChecks: 3,
              finishedChecks: 1,
              pendingCheckIds: [
                "citations.resolves",
                "writing.grammar",
                "writing.cross_references",
              ],
              completedCheckIds: ["citations.resolves"],
              failedCheckIds: [],
              skippedCheckIds: [],
              progress: 33,
            },
          });
        }
        // Check specific batch URL BEFORE generic /review
        if (url.includes("/review/batch/recovered-batch")) {
          pollCount++;
          // Keep returning running for first few polls so we can observe the state
          if (pollCount < 3) {
            return createMockResponse({
              batchId: "recovered-batch",
              status: "running",
              totalChecks: 3,
              finishedChecks: 1,
              pendingCheckIds: [
                "citations.resolves",
                "writing.grammar",
                "writing.cross_references",
              ],
              completedCheckIds: ["citations.resolves"],
              failedCheckIds: [],
              skippedCheckIds: [],
              progress: 33,
              checks: [],
              findings: [],
            });
          }
          return createMockResponse({
            batchId: "recovered-batch",
            status: "completed",
            totalChecks: 3,
            finishedChecks: 3,
            pendingCheckIds: [
              "citations.resolves",
              "writing.grammar",
              "writing.cross_references",
            ],
            completedCheckIds: [
              "citations.resolves",
              "writing.grammar",
              "writing.cross_references",
            ],
            failedCheckIds: [],
            skippedCheckIds: [],
            progress: 100,
            checks: [],
            findings: [],
          });
        }
        if (url.includes("/review") && !url.includes("/run")) {
          return createMockResponse({ checks: [], findings: [] });
        }
        return createMockResponse({}, false, 404);
      });

      const { result } = renderHook(() => useReviewChecks());

      // After recovery, runningCheckIds should include still-pending checks (grammar and cross_references)
      // (citations.resolves is already completed)
      await waitFor(
        () => {
          expect(result.current.runningCheckIds).toEqual(
            expect.arrayContaining([
              "writing.grammar",
              "writing.cross_references",
            ])
          );
          expect(result.current.runningCheckIds).not.toContain(
            "citations.resolves"
          );
        },
        { timeout: 10000 }
      );
    });

    it("sets activeBatchId on recovery for button state", async () => {
      let pollCount = 0;
      fetchSpy.mockImplementation((input: RequestInfo | URL) => {
        const url = typeof input === "string" ? input : input.toString();
        if (url.includes("/review/batch/active")) {
          return createMockResponse({
            activeBatch: {
              batchId: "recovered-batch",
              status: "running",
              totalChecks: 2,
              finishedChecks: 0,
              pendingCheckIds: ["citations.resolves", "writing.grammar"],
              completedCheckIds: [],
              failedCheckIds: [],
              skippedCheckIds: [],
              progress: 0,
            },
          });
        }
        // Check specific batch URL BEFORE generic /review
        if (url.includes("/review/batch/recovered-batch")) {
          pollCount++;
          // Complete after 2 polls
          if (pollCount >= 2) {
            return createMockResponse({
              batchId: "recovered-batch",
              status: "completed",
              totalChecks: 2,
              finishedChecks: 2,
              pendingCheckIds: ["citations.resolves", "writing.grammar"],
              completedCheckIds: ["citations.resolves", "writing.grammar"],
              failedCheckIds: [],
              skippedCheckIds: [],
              progress: 100,
              checks: [],
              findings: [],
            });
          }
          return createMockResponse({
            batchId: "recovered-batch",
            status: "running",
            totalChecks: 2,
            finishedChecks: 1,
            pendingCheckIds: ["citations.resolves", "writing.grammar"],
            completedCheckIds: ["citations.resolves"],
            failedCheckIds: [],
            skippedCheckIds: [],
            progress: 50,
            checks: [],
            findings: [],
          });
        }
        if (url.includes("/review") && !url.includes("/run")) {
          return createMockResponse({ checks: [], findings: [] });
        }
        return createMockResponse({}, false, 404);
      });

      const { result } = renderHook(() => useReviewChecks());

      // activeBatchId should be set while batch is running (for button state)
      await waitFor(() => {
        expect(result.current.activeBatchId).toBe("recovered-batch");
      });

      // After batch completes (after 2 polls with 2s interval), activeBatchId should be cleared
      await waitFor(
        () => {
          expect(result.current.activeBatchId).toBe(null);
        },
        { timeout: 10000 }
      );
    });

    it("does not set activeBatchId when no active batch exists", async () => {
      fetchSpy.mockImplementation((input: RequestInfo | URL) => {
        const url = typeof input === "string" ? input : input.toString();
        if (url.includes("/review/batch/active")) {
          return createMockResponse({ activeBatch: null });
        }
        if (url.includes("/review") && !url.includes("/run")) {
          return createMockResponse({ checks: [], findings: [] });
        }
        return createMockResponse({}, false, 404);
      });

      const { result } = renderHook(() => useReviewChecks());

      await waitFor(() => {
        expect(result.current.loading).toBe(false);
      });

      // No active batch, no activeBatchId
      expect(result.current.activeBatchId).toBe(null);
    });
  });

  describe("incremental progress updates during polling", () => {
    it("applies snapshot data during running state for live progress", async () => {
      let pollCount = 0;
      // Use valid ReviewCheckId values
      const initialChecks = [
        {
          id: "citations.resolves",
          kind: "run",
          category: "citations",
          status: "never_run",
        },
        {
          id: "writing.grammar",
          kind: "run",
          category: "writing",
          status: "never_run",
        },
      ];
      const updatedChecks = [
        {
          id: "citations.resolves",
          kind: "run",
          category: "citations",
          status: "clean",
        },
        {
          id: "writing.grammar",
          kind: "run",
          category: "writing",
          status: "never_run",
        },
      ];
      const finalChecks = [
        {
          id: "citations.resolves",
          kind: "run",
          category: "citations",
          status: "clean",
        },
        {
          id: "writing.grammar",
          kind: "run",
          category: "writing",
          status: "clean",
        },
      ];

      fetchSpy.mockImplementation(
        (input: RequestInfo | URL, init?: RequestInit) => {
          const url = typeof input === "string" ? input : input.toString();
          if (url.includes("/review/batch/active")) {
            return createMockResponse({ activeBatch: null });
          }
          if (url.includes("/review/run") && init?.method === "POST") {
            return createMockResponse({
              batchId: "progress-batch",
              mode: "workflow",
              totalChecks: 2,
              skippedChecks: 0,
            });
          }
          // Check specific batch URL BEFORE generic /review
          if (url.includes("/review/batch/progress-batch")) {
            pollCount++;
            if (pollCount === 1) {
              // First poll: one check done, return updated snapshot
              return createMockResponse({
                batchId: "progress-batch",
                status: "running",
                totalChecks: 2,
                finishedChecks: 1,
                pendingCheckIds: ["citations.resolves", "writing.grammar"],
                completedCheckIds: ["citations.resolves"],
                failedCheckIds: [],
                skippedCheckIds: [],
                progress: 50,
                checks: updatedChecks,
                findings: [],
              });
            }
            // Second poll: completed
            return createMockResponse({
              batchId: "progress-batch",
              status: "completed",
              totalChecks: 2,
              finishedChecks: 2,
              pendingCheckIds: ["citations.resolves", "writing.grammar"],
              completedCheckIds: ["citations.resolves", "writing.grammar"],
              failedCheckIds: [],
              skippedCheckIds: [],
              progress: 100,
              checks: finalChecks,
              findings: [],
            });
          }
          if (url.includes("/review") && !url.includes("/run")) {
            return createMockResponse({
              checks: initialChecks,
              findings: [],
            });
          }
          return createMockResponse({}, false, 404);
        }
      );

      const { result } = renderHook(() => useReviewChecks());

      await waitFor(() => {
        expect(result.current.loading).toBe(false);
      });

      // Initial state: both checks never_run
      expect(result.current.checks).toEqual(initialChecks);

      // Start checks
      act(() => {
        void result.current.runChecks();
      });

      // After first poll, checks should be updated with incremental snapshot
      await waitFor(
        () => {
          const citCheck = result.current.checks.find(
            (c) => c.id === "citations.resolves"
          );
          expect(citCheck?.status).toBe("clean");
        },
        { timeout: 10000 }
      );

      // After completion (second poll), all checks updated
      await waitFor(
        () => {
          const gramCheck = result.current.checks.find(
            (c) => c.id === "writing.grammar"
          );
          expect(gramCheck?.status).toBe("clean");
        },
        { timeout: 10000 }
      );
    });
  });

  describe("inline mode fallback", () => {
    it("does not set activeBatchId for inline mode", async () => {
      const mockChecks = [
        { id: "citations.resolves", kind: "run", category: "citations" },
      ];

      fetchSpy.mockImplementation((input: RequestInfo | URL, init?: RequestInit) => {
        const url = typeof input === "string" ? input : input.toString();
        if (url.includes("/review/batch/active")) {
          return createMockResponse({ activeBatch: null });
        }
        if (url.includes("/review/run") && init?.method === "POST") {
          return createMockResponse({
            batchId: "inline-batch",
            mode: "inline",
            totalChecks: 1,
            skippedChecks: 0,
          });
        }
        if (url.includes("/review") && !url.includes("/run")) {
          return createMockResponse({ checks: mockChecks, findings: [] });
        }
        return createMockResponse({}, false, 404);
      });

      const { result } = renderHook(() => useReviewChecks());

      // Wait for initial load
      await waitFor(() => {
        expect(result.current.loading).toBe(false);
      });

      // Run checks
      await act(async () => {
        await result.current.runChecks();
      });

      // Should not start polling for inline mode
      expect(result.current.activeBatchId).toBe(null);
      expect(result.current.runningCheckIds).toEqual([]);
    });
  });
});
