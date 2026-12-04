/**
 * Prompt versions per LLM family, stamped on every snapshot. Bump a
 * family's version whenever its prompt or schema changes: the cache key
 * includes it, so old outputs are not reused.
 */
export const DOSSIER_PROMPT_VERSIONS: Record<string, string> = {};
