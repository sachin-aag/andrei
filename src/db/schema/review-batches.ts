import { createId } from "@paralleldrive/cuid2";
import {
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  text,
  timestamp,
} from "drizzle-orm/pg-core";
import { reports } from "./index";

export const reviewBatchStatusEnum = pgEnum("review_batch_status", [
  "pending",
  "running",
  "completed",
  "failed",
]);

/**
 * Tracks a batch run of multiple review checks. When a user clicks "Run all
 * checks" or "Run category", a batch is created. The durable workflow updates
 * progress as each check completes; the UI polls for status.
 */
export const reviewBatches = pgTable(
  "review_batches",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => createId()),
    reportId: text("report_id")
      .notNull()
      .references(() => reports.id, { onDelete: "cascade" }),
    status: reviewBatchStatusEnum("status").notNull().default("pending"),
    /** Check IDs requested in this batch (may include skipped-fresh ones). */
    requestedCheckIds: jsonb("requested_check_ids").notNull().$type<string[]>(),
    /** Check IDs that will actually run (excludes fresh-skipped). */
    pendingCheckIds: jsonb("pending_check_ids").notNull().$type<string[]>(),
    /** Check IDs that have completed successfully. */
    completedCheckIds: jsonb("completed_check_ids").notNull().$type<string[]>().default([]),
    /** Check IDs that failed. */
    failedCheckIds: jsonb("failed_check_ids").notNull().$type<string[]>().default([]),
    /** Check IDs skipped due to fresh content hash. */
    skippedCheckIds: jsonb("skipped_check_ids").notNull().$type<string[]>().default([]),
    /** Total number of checks that will run (excluding skipped). */
    totalChecks: integer("total_checks").notNull().default(0),
    /** Number of completed checks (success + failure). */
    finishedChecks: integer("finished_checks").notNull().default(0),
    /** User who started the batch. */
    createdBy: text("created_by"),
    /** Error message if the entire batch failed. */
    error: text("error"),
    startedAt: timestamp("started_at", { withTimezone: true }),
    finishedAt: timestamp("finished_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => ({
    reportCreatedIdx: index("review_batches_report_created_idx").on(
      t.reportId,
      t.createdAt
    ),
    reportStatusIdx: index("review_batches_report_status_idx").on(
      t.reportId,
      t.status
    ),
  })
);
