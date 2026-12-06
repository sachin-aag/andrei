/**
 * Prompt versions per LLM family, stamped on every snapshot. Bump a
 * family's version whenever its prompt or schema changes: the cache key
 * includes it, so old outputs are not reused.
 */
export const DOSSIER_PROMPT_VERSIONS: Record<string, string> = {
  intended_purpose: "ip-2026-12-04.1",
  specimens: "sp-2026-12-04.1",
  performance: "perf-2026-12-04.1",
  gspr_na_judgement: "gspr-na-2026-12-04.1",
  element_checklist: "elements-2026-12-04.1",
  risk_control_coverage: "rc-2026-12-04.1",
  interference_judgement: "intf-2026-12-04.1",
  /** Tracked-change fix drafting (P9); not a check, so not part of a snapshot's findings. */
  patch_draft: "patch-2026-12-05.1",
};
