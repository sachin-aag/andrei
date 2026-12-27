import { NextResponse, after } from "next/server";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { comments, reports } from "@/db/schema";
import { getCurrentUser } from "@/lib/auth/session";
import { auditActorFromUser, recordAuditEvent } from "@/lib/audit";
import { isAiSuggestionKind } from "@/lib/ai/suggestion-gating";
import { flushLangfuseScores } from "@/lib/observability/langfuse-scores";
import { recordUserSuggestionDecision } from "@/lib/eval/elr/record-decision";

const patchSchema = z.object({
  status: z.enum(["open", "resolved", "dismissed"]).optional(),
  content: z.string().optional(),
  operations: z
    .array(
      z.object({
        opIndex: z.number(),
        coverage: z.number(),
        classification: z.enum(["edit", "rewrite"]),
      })
    )
    .optional(),
});

function canResolveThread(user: { id: string; role: string }, report: { authorId: string }) {
  if (user.role === "manager") return true;
  return user.id === report.authorId;
}

function canEditCommentContent(user: { id: string; role: string }, comment: { authorId: string }) {
  if (user.role === "manager") return true;
  return user.id === comment.authorId;
}

export async function PATCH(
  req: Request,
  { params }: { params: Promise<{ reportId: string; commentId: string }> }
) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const { reportId, commentId } = await params;

  const parse = patchSchema.safeParse(await req.json().catch(() => ({})));
  if (!parse.success) {
    return NextResponse.json({ error: "Invalid payload" }, { status: 400 });
  }

  const [row] = await db
    .select()
    .from(comments)
    .where(and(eq(comments.id, commentId), eq(comments.reportId, reportId)));
  if (!row) return NextResponse.json({ error: "Not found" }, { status: 404 });

  const [report] = await db.select().from(reports).where(eq(reports.id, reportId));
  if (!report) return NextResponse.json({ error: "Not found" }, { status: 404 });

  if (parse.data.status != null && !canResolveThread(user, report)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  let threadRootId = commentId;
  if (row.parentId) {
    let node = row;
    while (node.parentId) {
      const [up] = await db
        .select()
        .from(comments)
        .where(and(eq(comments.id, node.parentId), eq(comments.reportId, reportId)));
      if (!up) break;
      node = up;
    }
    threadRootId = node.id;
  }

  if (parse.data.content != null) {
    if (row.locked) {
      return NextResponse.json(
        { error: "Imported Word comments cannot be edited" },
        { status: 403 }
      );
    }
    const mayEditAiPayload =
      isAiSuggestionKind(row.kind) && canResolveThread(user, report);
    if (!canEditCommentContent(user, row) && !mayEditAiPayload) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }
    const [updated] = await db
      .update(comments)
      .set({ content: parse.data.content })
      .where(and(eq(comments.id, commentId), eq(comments.reportId, reportId)))
      .returning();

    await recordAuditEvent({
      actor: auditActorFromUser(user),
      action: "comment_updated",
      entityType: "comment",
      entityId: commentId,
      reportId,
      summary: "Comment content updated",
      oldValue: { content: row.content },
      newValue: { content: parse.data.content },
    });

    if (parse.data.status == null) {
      return NextResponse.json({ comment: updated });
    }
  }

  if (parse.data.status != null) {
    const [updated] = await db
      .update(comments)
      .set({ status: parse.data.status })
      .where(and(eq(comments.id, threadRootId), eq(comments.reportId, reportId)))
      .returning();

    // A human resolving an AI suggestion is the sign-off moment: the AI's
    // content only enters the report because this person accepted it.
    if (isAiSuggestionKind(row.kind) && parse.data.status === "resolved") {
      await recordAuditEvent({
        actor: auditActorFromUser(user),
        action: "suggestion_applied",
        entityType: "suggestion",
        entityId: threadRootId,
        reportId,
        summary: `AI ${row.kind === "ai_redraft" ? "draft" : "suggestion"} for ${row.section ?? "report"}${row.contentPath ? ` · ${row.contentPath}` : ""} reviewed and applied by ${user.name}`,
        oldValue: { status: row.status },
        newValue: {
          status: "resolved",
          kind: row.kind,
          section: row.section,
          contentPath: row.contentPath,
          aiContent: row.content,
        },
      });
      for (const op of parse.data.operations ?? []) {
        await recordAuditEvent({
          actor: auditActorFromUser(user),
          action: "suggestion_operation_applied",
          entityType: "suggestion",
          entityId: threadRootId,
          reportId,
          summary: `Suggestion operation ${op.opIndex} (${op.classification}, coverage ${op.coverage.toFixed(2)}) applied`,
          newValue: {
            commentId: threadRootId,
            opIndex: op.opIndex,
            coverage: op.coverage,
            classification: op.classification,
          },
        });
      }
      after(async () => {
        await recordUserSuggestionDecision({
          reportId,
          documentType: report.documentType,
          documentNo: report.documentNo,
          reportMetadata: report.metadata,
          suggestionId: threadRootId,
          decision: "accepted",
          section: row.section,
          contentPath: row.contentPath,
          kind: row.kind,
          commentContent: parse.data.content ?? row.content,
        });
        await flushLangfuseScores();
      });
    } else if (isAiSuggestionKind(row.kind) && parse.data.status === "dismissed") {
      after(async () => {
        await recordUserSuggestionDecision({
          reportId,
          documentType: report.documentType,
          documentNo: report.documentNo,
          reportMetadata: report.metadata,
          suggestionId: threadRootId,
          decision: "dismissed",
          section: row.section,
          contentPath: row.contentPath,
          kind: row.kind,
          commentContent: parse.data.content ?? row.content,
        });
        await flushLangfuseScores();
      });
      await recordAuditEvent({
        actor: auditActorFromUser(user),
        action: "comment_status_changed",
        entityType: "comment",
        entityId: threadRootId,
        reportId,
        summary: `Comment thread marked ${parse.data.status}`,
        oldValue: { status: row.status },
        newValue: { status: parse.data.status },
      });
    } else {
      await recordAuditEvent({
        actor: auditActorFromUser(user),
        action: "comment_status_changed",
        entityType: "comment",
        entityId: threadRootId,
        reportId,
        summary: `Comment thread marked ${parse.data.status}`,
        oldValue: { status: row.status },
        newValue: { status: parse.data.status },
      });
    }

    return NextResponse.json({ comment: updated });
  }

  return NextResponse.json({ error: "Nothing to update" }, { status: 400 });
}

export async function DELETE(
  _req: Request,
  { params }: { params: Promise<{ reportId: string; commentId: string }> }
) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const { reportId, commentId } = await params;

  const [row] = await db
    .select()
    .from(comments)
    .where(and(eq(comments.id, commentId), eq(comments.reportId, reportId)));
  if (!row) return NextResponse.json({ error: "Not found" }, { status: 404 });

  const [report] = await db.select().from(reports).where(eq(reports.id, reportId));
  if (!report) return NextResponse.json({ error: "Not found" }, { status: 404 });

  const isAiThread =
    row.authorId === "ai" ||
    row.kind.startsWith("ai_");
  const isImportedThread = row.locked || row.kind === "word_import";
  const canDelete =
    user.id === row.authorId ||
    user.role === "manager" ||
    (isImportedThread && canResolveThread(user, report)) ||
    (isAiThread && canResolveThread(user, report));

  if (!canDelete) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  if (isAiThread) {
    await db
      .update(comments)
      .set({ status: "dismissed" })
      .where(and(eq(comments.id, commentId), eq(comments.reportId, reportId)));

    await recordAuditEvent({
      actor: auditActorFromUser(user),
      action: "comment_deleted",
      entityType: "comment",
      entityId: commentId,
      reportId,
      summary: "AI suggestion dismissed",
      oldValue: { status: row.status },
      newValue: { status: "dismissed" },
    });

    after(async () => {
      await recordUserSuggestionDecision({
        reportId,
        documentType: report.documentType,
        documentNo: report.documentNo,
        reportMetadata: report.metadata,
        suggestionId: commentId,
        decision: "dismissed",
        section: row.section,
        contentPath: row.contentPath,
        kind: row.kind,
        commentContent: row.content,
      });
      await flushLangfuseScores();
    });

    return NextResponse.json({ ok: true });
  }

  await recordAuditEvent({
    actor: auditActorFromUser(user),
    action: "comment_deleted",
    entityType: "comment",
    entityId: commentId,
    reportId,
    summary: "Comment deleted",
    oldValue: { content: row.content, status: row.status },
  });

  await db
    .delete(comments)
    .where(and(eq(comments.id, commentId), eq(comments.reportId, reportId)));
  return NextResponse.json({ ok: true });
}
