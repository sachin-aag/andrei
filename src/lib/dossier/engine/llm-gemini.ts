import { generateText, Output } from "ai";
import type { ZodType } from "zod";
import { resolveGoogleLanguageModel } from "@/lib/ai/resolve-google-language-model";
import { buildGeminiThoughtSummaryProviderOptions } from "@/lib/eval/eval-generation-options";
import { langfuseGenerateTextTelemetry } from "@/lib/observability/langfuse";
import type { LlmCall } from "@/lib/dossier/engine/llm";

/**
 * Plain Gemini structured call (no DB): temperature 0, JSON schema output.
 * The server wrapper adds the AI budget gate and usage accounting.
 */
export function geminiStructuredCall(
  modelId: string,
  options: { onUsage?: (usage: unknown) => Promise<void> | void } = {}
): LlmCall {
  return async (prompt: string, schema: ZodType<unknown>) => {
    const result = await generateText({
      model: resolveGoogleLanguageModel(modelId, { vertexLocation: "global" }),
      output: Output.object({ schema }),
      temperature: 0,
      providerOptions: buildGeminiThoughtSummaryProviderOptions({ thinkingLevel: "low", includeThoughts: false }),
      prompt,
      ...langfuseGenerateTextTelemetry({ functionId: "dossier-extract", metadata: { feature: "dossier_checks" } }),
    });
    await options.onUsage?.(result.usage);
    return result.output;
  };
}

/** True when some Gemini credential is configured (checks that need the model say so otherwise). */
export function geminiConfigured(): boolean {
  return Boolean(
    process.env.GOOGLE_VERTEX_PROJECT?.trim() ||
      process.env.GOOGLE_GENERATIVE_AI_API_KEY?.trim() ||
      process.env.AI_GATEWAY_API_KEY?.trim() ||
      process.env.VERCEL_OIDC_TOKEN?.trim() ||
      process.env.VERCEL
  );
}
