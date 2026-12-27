/**
 * ELR eval env flags. Live capture has no kill switch — it runs whenever
 * Langfuse keys exist. `ELR_JUDGE_UPLOAD` stays opt-in because it writes
 * scores onto the live Langfuse project.
 */

export function isTruthyEnv(value: string | undefined): boolean {
  if (!value) return false;
  const normalized = value.trim().toLowerCase();
  return normalized === "1" || normalized === "true" || normalized === "yes";
}

type EnvBag = Record<string, string | undefined>;

/**
 * Fraction of draft-producing turns to capture when there is no
 * accept / dismiss / heavy-edit signal. Clamped to [0, 1]. Default 0.1.
 */
export function elrDatasetSampleRate(env: EnvBag = process.env): number {
  const raw = env.ELR_DATASET_SAMPLE_RATE?.trim();
  if (!raw) return 0.1;
  const parsed = Number(raw);
  if (!Number.isFinite(parsed)) return 0.1;
  if (parsed <= 0) return 0;
  if (parsed >= 1) return 1;
  return parsed;
}

/** Upload judge scores to Langfuse. Off unless explicitly set. */
export function isElrJudgeUploadEnabled(env: EnvBag = process.env): boolean {
  return isTruthyEnv(env.ELR_JUDGE_UPLOAD);
}
