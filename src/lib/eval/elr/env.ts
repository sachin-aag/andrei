/**
 * ELR dataset capture and judge flags. Capture is off unless
 * `ELR_DATASET_CAPTURE` is a truthy value — ingest copies customer drafts
 * into Langfuse, so it must be an explicit choice.
 */

export function isTruthyEnv(value: string | undefined): boolean {
  if (!value) return false;
  const normalized = value.trim().toLowerCase();
  return normalized === "1" || normalized === "true" || normalized === "yes";
}

type EnvBag = Record<string, string | undefined>;

export function isElrDatasetCaptureEnabled(
  env: EnvBag = process.env
): boolean {
  return isTruthyEnv(env.ELR_DATASET_CAPTURE);
}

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
