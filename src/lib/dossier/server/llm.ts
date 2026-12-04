import { eq } from "drizzle-orm";
import { db } from "@/db";
import { dossierLlmCache } from "@/db/schema";
import { assertAiBudgetAvailable } from "@/lib/ai/usage";
import { recordAiUsage } from "@/lib/ai/usage/record";
import { createLlmRunner, DOSSIER_LLM_MODEL_ID, type LlmStore } from "@/lib/dossier/engine/llm";
import { geminiConfigured, geminiStructuredCall } from "@/lib/dossier/engine/llm-gemini";
import type { LlmRunner } from "@/lib/dossier/engine/types";

const dbStore: LlmStore = {
  async get(key) {
    const [row] = await db.select({ output: dossierLlmCache.output }).from(dossierLlmCache).where(eq(dossierLlmCache.key, key)).limit(1);
    return row?.output;
  },
  async set(key, value, meta) {
    await db
      .insert(dossierLlmCache)
      .values({ key, output: value as object, family: meta.family, promptVersion: meta.promptVersion, modelId: meta.modelId })
      .onConflictDoNothing();
  },
};

/** ALLOW_TEST_STUB_DOSSIER_LLM: replay the mock dossier recording (E2E, no AI key). Never on Vercel. */
export function isTestStubDossierLlm(): boolean {
  return process.env.ALLOW_TEST_STUB_DOSSIER_LLM === "true";
}

/**
 * LLM runner for a snapshot: the DB cache first, Gemini on a miss (budget
 * gated, usage recorded). Null when no credential is configured; LLM
 * checks then report that they could not run.
 */
export async function dossierLlmRunner(userId: string): Promise<LlmRunner | null> {
  if (isTestStubDossierLlm()) {
    const { replayLlmRunner } = await import("@/lib/dossier/eval/llm-replay");
    return replayLlmRunner();
  }
  if (!geminiConfigured()) return null;
  return createLlmRunner({
    modelId: DOSSIER_LLM_MODEL_ID,
    store: dbStore,
    concurrency: 6,
    call: async (prompt, schema) => {
      await assertAiBudgetAvailable();
      return geminiStructuredCall(DOSSIER_LLM_MODEL_ID, {
        onUsage: (usage) => recordAiUsage({ feature: "dossier_checks", modelId: DOSSIER_LLM_MODEL_ID, usage, userId }),
      })(prompt, schema);
    },
  });
}
