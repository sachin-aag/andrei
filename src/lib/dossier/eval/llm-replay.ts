import fs from "node:fs";
import path from "node:path";
import { createLlmRunner, DOSSIER_LLM_MODEL_ID, memoryLlmStore } from "@/lib/dossier/engine/llm";
import type { LlmRunner } from "@/lib/dossier/engine/types";
import { MOCK_DOSSIER_DIR } from "@/lib/dossier/eval/mock-dossier";

/**
 * Recorded Gemini outputs for the mock dossier, keyed like the live cache
 * (family + prompt version + model + passage hash). The eval, unit tests and
 * E2E (ALLOW_TEST_STUB_DOSSIER_LLM) replay it, so check results are
 * deterministic without an AI key. Refresh with `pnpm dossier-eval --live-checks --record`.
 */
export const LLM_RECORDING_FILE = path.join(MOCK_DOSSIER_DIR, "llm-recording.json");

type Recording = { model: string; entries: Record<string, unknown> };

export function readLlmRecording(file = LLM_RECORDING_FILE): Recording {
  if (!fs.existsSync(file)) return { model: DOSSIER_LLM_MODEL_ID, entries: {} };
  return JSON.parse(fs.readFileSync(file, "utf8")) as Recording;
}

export function replayLlmRunner(file = LLM_RECORDING_FILE): LlmRunner & { flush?: () => Promise<void> } {
  const recording = readLlmRecording(file);
  return createLlmRunner({ modelId: recording.model, store: memoryLlmStore(recording.entries) });
}

/** Calls Gemini for anything not recorded yet and writes the recording back (eval only). */
export async function recordingLlmRunner(file = LLM_RECORDING_FILE): Promise<LlmRunner & { flush: () => Promise<void> }> {
  const { geminiStructuredCall } = await import("@/lib/dossier/engine/llm-gemini");
  const recording = readLlmRecording(file);
  const model = DOSSIER_LLM_MODEL_ID;
  const store = memoryLlmStore(recording.model === model ? recording.entries : {});
  const used = new Set<string>();
  const runner = createLlmRunner({
    modelId: model,
    concurrency: 6,
    store: {
      async get(key) {
        used.add(key);
        return store.get(key);
      },
      async set(key, value, meta) {
        used.add(key);
        await store.set(key, value, meta);
      },
    },
    call: geminiStructuredCall(model),
  });
  return {
    ...runner,
    async flush() {
      // Keep only entries this run used, so stale prompts do not pile up.
      const entries = Object.fromEntries(Object.entries(store.entries()).filter(([key]) => used.has(key)));
      fs.writeFileSync(file, `${JSON.stringify({ model, entries }, null, 1)}\n`);
    },
  };
}
