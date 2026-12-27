# ELR eval infrastructure

Two Langfuse datasets per tenant plus a Gemini 4 Neon judge. Live capture
runs for **every document type** when Langfuse keys exist (no env kill
switch). Gold cases and the judge stay ELR / SOP/DP/QA/014. The live MJ
chat model stays Gemini. The coding agent for this job is Grok 4.6
(`ELR_CODING_MODEL_SPEC`) — it is not called from the judge.

## Datasets

| Name | Item |
|------|------|
| `elr-date-selection-{tenant}` | One date-bearing draft (ELR identity / F10 table dates) |
| `elr-prose-claims-{tenant}` | One narrative / assessment draft (any document type) |

`{tenant}` is the pack id (`mj`, `demo`, `convergent`, `3xper`, `ami`). MJ
production and MJ preview both write `…-mj`. A demo deploy never shares an
eval set with MJ. Public gold syncs only into the MJ datasets.

The unit is a **suggestion**, not a whole chat turn. Traces are seeds:
`expectedOutput` stays empty until a gold item is synced. `sourceTraceId`
points at the producing assistant turn when `chat_messages.metadata.traceId`
is stored. `metadata.documentType` records which form produced the draft.

## Criteria

`pass` | `fail` | `unknown` | `not_applicable`

| Criterion | Code overlay | Judge |
|-----------|--------------|-------|
| `date_correctness` | Exact match only when gold `expected.dates` is verified. Confirmed-wrong values fail. Provisional next-PRQ (29/06/26) is not an exact-match answer. | Label meaning, SOP/DP/QA/014 §7.17.17 next-due vs copy-issue stamp |
| `claim_fairness` | — | Overclaim class (unbroken traceability, zero product scrap) |
| `grounding` | — | Every hard fact needs a retrieved page |
| `completeness` | Blank required date columns | Blank justified only when cited pages have no value |
| `format_compliance` | F10-shaped headers from `elrTableHeadersForSection`. F22 is the title-page format number, not extra columns | — |

Code `pass`/`fail` wins over the judge. `unknown` / `not_applicable` do not.

## Commands

```bash
pnpm elr-eval -- --dry-run
pnpm elr-eval -- --setup --sync-gold
pnpm elr-eval -- --judge --calibrate   # one Neon pass; prints scores then TPR/TNR
pnpm elr-eval -- --backfill          # count only
pnpm elr-eval -- --backfill --write  # copies customer drafts — operator choice
pnpm elr-eval -- --list
pnpm elr-eval -- --experiment        # refused unless ELR_JUDGE_UPLOAD=true
```

Default is dry-run. `--sync-gold` writes only the public `ELR_GOLD_CASES`
into the MJ datasets (no customer transcripts). Copy
`scripts/eval/elr-labels.local.example.json` to gitignored
`scripts/eval/elr-labels.local.json` for private overlays; `--judge` /
`--calibrate` merge that file, `--sync-gold` does not.

## Env

| Variable | Default | Effect |
|----------|---------|--------|
| `ELR_DATASET_SAMPLE_RATE` | `0.1` | Fraction of draft-producing turns with no other signal |
| `ELR_JUDGE_UPLOAD` | off | Allow `--experiment` to write judge scores to Langfuse |
| `GOOGLE_VERTEX_PROJECT` | — | Judge uses Vertex first (`ELR_JUDGE_MODEL_SPEC`: `google` / `gemini-4-neon` / `global`) |
| `LANGFUSE_PUBLIC_KEY` / `LANGFUSE_SECRET_KEY` | — | Dataset create, gold sync, capture, experiment |
| `AI_GATEWAY_API_KEY` | — | Not required for the judge when Vertex is set |

Capture has no kill-switch env var. Turning it off is a code change. Without
Langfuse keys, capture is a no-op. Do not put the judge on
`spacexai/grok-4.6` or the `gateway` provider.

## Capture signals

Always on for every document type when Langfuse keys exist. Pattern-based
PII redaction (email, phone, signature labels, optional workspace names) on
ingest. Existing production chat traces are unchanged.

- Accept / user dismiss (comment PATCH / DELETE)
- Heavy edit: open AI draft vs live field after a later chat turn or section save
- Post-accept edit: a resolved (applied) draft whose live field no longer
  matches `suggestionIntent` (append and in-place rewrite). Untouched
  accepted drafts stay `accepted`. The original AI draft stays in
  `metadata.modelOutput`; the PII-redacted live field is
  `metadata.editedText`. `expectedOutput` stays empty until gold sync.
- Sampled draft-producing turns at `ELR_DATASET_SAMPLE_RATE`
- Skip `already_present` and `superseded_by:*` — not user dismissals
- Section-save captures only the saved section (not sibling sections),
  resolve the producing chat turn from one assistant-message lookup
  (`sourceTraceId`, `modelId`, `promptVersion`, `chatSessionId`), and
  coalesce PATCH autosaves (~2.5 min, skip unchanged payloads). Unload
  POST / `sendBeacon` flushes a changed payload immediately.

`suggestion_decision` and `user_edited_after` attach to the producing
Langfuse trace when `traceId` is stored on the assistant row; otherwise the
producing chat session, then the report id (inline `/suggestions`).

## Langfuse testing (preview vs main)

Capture works on any pack preview (demo investigation, MJ ELR, and so on).
Gold sync and the Neon judge are laptop commands (Vertex + Langfuse keys),
not the Vercel preview UI. Public gold is MJ-only.

**On any pack preview**

1. Open a report in Agent (investigation on demo is enough). Ask for a
   draft, apply one card, dismiss another, and heavily edit a third then
   save the section. Chat and auto-save should still complete — capture is
   fire-and-forget.
2. If this preview has Langfuse keys, new items appear in
   `elr-date-selection-{tenant}` / `elr-prose-claims-{tenant}` as
   `unreviewed` seeds (not gold). Demo traffic must land in `…-demo`, MJ
   traffic in `…-mj`. They must not land in an unscoped `elr-date-selection`.
3. On MJ, an Equipment Lifecycle Report date fill still lands in
   `elr-date-selection-mj`; an investigation Define draft lands in
   `elr-prose-claims-mj`. `metadata.documentType` distinguishes them.

**Laptop (not preview, not production)**

1. `pnpm elr-eval -- --dry-run` — lists gold ids against `…-mj` dataset names.
2. `pnpm elr-eval -- --setup --sync-gold` — creates the MJ datasets and
   writes the six public gold items (no customer drafts).
3. `pnpm elr-eval -- --list` — confirm those ids in Langfuse.
4. `pnpm elr-eval -- --judge --calibrate` — one Gemini 4 Neon pass (Vertex).
   Expect date_correctness and claim_fairness to match proposed labels.
   `gold-synthetic-fair-calibration` grounding may fail (draft says “six”
   records; cited page lists two) — resolve the gold text or keep the fail
   before treating TNR as a harness regression.
5. Do **not** run `--backfill --write` unless you intend to copy customer
   drafts from the `DATABASE_URL` in your env.
6. `--experiment` only with `ELR_JUDGE_UPLOAD=true`.

**Main / production only**

Nothing in this PR *requires* waiting for main. Optional after merge:

- Confirm a real production accept/dismiss shows up in that pack’s
  `{slice}-{tenant}` datasets (preview and production for the same pack
  share the tenant slug, so this is volume/production-path confirmation,
  not a different eval bucket).
- `--backfill --write` against the production DB if you want historical
  accepts/dismisses as seeds. That copies customer drafts — operator choice.

**After both harness and measurement are in**

- New captured items are seeds (`unreviewed`); they are not gold until
  labelled. Gold stays in the MJ datasets only.
- Private overlays: `scripts/eval/elr-labels.local.json` (gitignored).
  `--judge` / `--calibrate` merge it; `--sync-gold` does not.

## Gold notes (open)

- Next PRQ due **29/06/26** is provisional (yearly cycle from SOP/DP/QA/014
  §7.17.17). MJ has not confirmed it. Not an exact-match gold answer.
- **06/03/26** (ISSUED BY QA stamp on PRQP-25-PR-001) is confirmed wrong.
- Public gold holds expected dates and synthetic overclaim prose, not
  customer drafts. Labels are `proposed_label` until a human verifies them.
