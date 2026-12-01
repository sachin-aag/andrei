import { NextResponse } from "next/server";
import { z } from "zod";
import { finalizeReportAttachment } from "@/lib/attachments/finalize-report-attachment";
import { getCurrentUser } from "@/lib/auth/session";
import { requireReportAccess } from "@/lib/reports/require-report-access";

export const runtime = "nodejs";
/** Inline ingest (preview) can run Vertex extract+embed after the response. */
export const maxDuration = 300;

const bodySchema = z.object({
  generation: z.string().optional(),
});

export async function POST(
  req: Request,
  { params }: { params: Promise<{ reportId: string; attachmentId: string }> }
) {
  const currentUser = await getCurrentUser();
  const { reportId, attachmentId } = await params;
  const access = await requireReportAccess(reportId, currentUser);
  if (!access.ok) {
    return NextResponse.json({ error: access.error }, { status: access.status });
  }
  if (!access.canMutateAttachments) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const body = await req.json().catch(() => ({}));
  const parsed = bodySchema.safeParse(body);
  return finalizeReportAttachment({
    user: access.user,
    reportId,
    attachmentId,
    requestedGeneration: parsed.success ? parsed.data.generation : undefined,
  });
}
