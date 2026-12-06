/**
 * Engine timing probe for plan 2 (P5): median wall time of the checks on the
 * IVD mock dossier with the replayed LLM, and recording misses (must be 0).
 * Usage: pnpm exec tsx scripts/eval/dossier-perf.ts [runs]
 */
import { createLlmRunner, memoryLlmStore } from "@/lib/dossier/engine/llm";
import { runLiveChecks } from "@/lib/dossier/eval/live-checks";
import { readLlmRecording } from "@/lib/dossier/eval/llm-replay";
import { MOCK_SPECS } from "@/lib/dossier/eval/mock-specs";
import type { OnboardingScenario } from "@/lib/dossier/eval/score-onboarding";
import { runSpecChecks } from "@/lib/dossier/eval/spec-checks";

async function main() {
  const runs = Number(process.argv[2] ?? 7);
  const recording = readLlmRecording();
  for (const scenario of ["v1", "v1+v2"] as OnboardingScenario[]) {
    const times: number[] = [];
    let misses = 0;
    for (let i = 0; i < runs; i += 1) {
      const store = memoryLlmStore(recording.entries);
      const llm = createLlmRunner({
        modelId: recording.model,
        store: {
          get: async (key) => {
            const hit = await store.get(key);
            if (hit === undefined || hit === null) misses += 1;
            return hit;
          },
          set: store.set.bind(store),
        },
      });
      const start = performance.now();
      await runLiveChecks(scenario, llm);
      times.push(performance.now() - start);
    }
    times.sort((a, b) => a - b);
    console.log(`${scenario}: median ${times[Math.floor(times.length / 2)]!.toFixed(0)} ms over ${runs} runs; recording misses ${misses / runs}`);
  }
  // Generated mocks (plan 2): rule checks only, same harness.
  for (const spec of Object.values(MOCK_SPECS).filter((s) => s.name !== "toy-dossier")) {
    const times: number[] = [];
    for (let i = 0; i < runs; i += 1) {
      const start = performance.now();
      await runSpecChecks(spec);
      times.push(performance.now() - start);
    }
    times.sort((a, b) => a - b);
    console.log(`${spec.name}: median ${times[Math.floor(times.length / 2)]!.toFixed(0)} ms over ${runs} runs (no model)`);
  }
}

void main();
