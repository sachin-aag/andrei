import { createHash } from "node:crypto";
import type { ZodType } from "zod";
import type { LlmFamilyRequest, LlmRunner } from "@/lib/dossier/engine/types";

/**
 * Cached structured LLM calls for extraction and judgement. One key per
 * (family, prompt version, model, passage): unchanged documents re-use their
 * outputs in later snapshots, and the eval / E2E replay a recording.
 */

/** Gemini model for dossier extraction (served from `global` on Vertex, like chat deep). */
export const DOSSIER_LLM_MODEL_ID = "gemini-3.7-flash";

export function llmCacheKey(request: Pick<LlmFamilyRequest, "family" | "promptVersion" | "input">, modelId: string): string {
  return createHash("sha256")
    .update([request.family, request.promptVersion, modelId, request.input].join("␟"))
    .digest("hex");
}

export type LlmStore = {
  get(key: string): Promise<unknown | undefined>;
  set(key: string, value: unknown, meta: { family: string; promptVersion: string; modelId: string }): Promise<void>;
};

export type LlmCall = (prompt: string, schema: ZodType<unknown>) => Promise<unknown>;

export function createLlmRunner(options: {
  modelId: string;
  store: LlmStore;
  /** Live model call; omitted → cache only (replay). */
  call?: LlmCall;
  /** Parallel calls allowed at once. */
  concurrency?: number;
}): LlmRunner {
  const limit = options.concurrency ?? 4;
  let active = 0;
  const waiting: (() => void)[] = [];
  const acquire = () =>
    new Promise<void>((resolve) => {
      if (active < limit) {
        active += 1;
        resolve();
      } else waiting.push(() => {
        active += 1;
        resolve();
      });
    });
  const release = () => {
    active -= 1;
    waiting.shift()?.();
  };
  const inflight = new Map<string, Promise<unknown>>();

  return {
    modelId: options.modelId,
    async run<T>(request: LlmFamilyRequest, schema: ZodType<T>): Promise<T | null> {
      const key = llmCacheKey(request, options.modelId);
      const cached = await options.store.get(key);
      if (cached !== undefined) {
        const parsed = schema.safeParse(cached);
        if (parsed.success) return parsed.data;
      }
      if (!options.call) return null;
      let pending = inflight.get(key);
      if (!pending) {
        pending = (async () => {
          await acquire();
          try {
            const output = await options.call!(request.prompt, schema as ZodType<unknown>);
            await options.store.set(key, output, {
              family: request.family,
              promptVersion: request.promptVersion,
              modelId: options.modelId,
            });
            return output;
          } finally {
            release();
          }
        })();
        inflight.set(key, pending);
      }
      const output = await pending;
      const parsed = schema.safeParse(output);
      return parsed.success ? parsed.data : null;
    },
  };
}

export function memoryLlmStore(initial: Record<string, unknown> = {}): LlmStore & { entries(): Record<string, unknown> } {
  const map = new Map(Object.entries(initial));
  return {
    async get(key) {
      return map.get(key);
    },
    async set(key, value) {
      map.set(key, value);
    },
    entries() {
      return Object.fromEntries([...map.entries()].sort(([a], [b]) => a.localeCompare(b)));
    },
  };
}
