# ELR eval infrastructure

Two Langfuse datasets plus a Gemini 4 Neon judge for Equipment Lifecycle
Report drafts. Capture is off unless `ELR_DATASET_CAPTURE` is set. The live
MJ chat model stays Gemini. The coding agent for this job is Grok 4.6
(`ELR_CODING_MODEL_SPEC`) — it is not called from the judge.

## Datasets

| Name | Item |
|------|------|
| `elr-date-selection` | One date-bearing draft (identity fields or F10 table dates) |
| `elr-prose-claims` | One narrative / assessment draft |

The unit is a **suggestion**, not a whole chat turn. Traces are seeds:
`expectedOutput` stays empty until a gold item is synced. `sourceTraceId`
points at the producing assistant turn when `chat_messages.metadata.traceId`
is stored.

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
(no customer transcripts). Copy `scripts/eval/elr-labels.local.example.json`
to gitignored `scripts/eval/elr-labels.local.json` for private overlays;
`--judge` / `--calibrate` merge that file, `--sync-gold` does not.

## Env

| Variable | Default | Effect |
|----------|---------|--------|
| `ELR_DATASET_CAPTURE` | off | Live ingest of accepted / dismissed / heavily edited / sampled ELR drafts |
| `ELR_DATASET_SAMPLE_RATE` | `0.1` | Fraction of draft-producing turns with no other signal |
| `ELR_JUDGE_UPLOAD` | off | Allow `--experiment` to write judge scores to Langfuse |
| `GOOGLE_VERTEX_PROJECT` | — | Judge uses Vertex first (`ELR_JUDGE_MODEL_SPEC`: `google` / `gemini-4-neon` / `global`) |
| `LANGFUSE_PUBLIC_KEY` / `LANGFUSE_SECRET_KEY` | — | Dataset create, gold sync, capture, experiment |
| `AI_GATEWAY_API_KEY` | — | Not required for the judge when Vertex is set |

Do not put the judge on `spacexai/grok-4.6` or the `gateway` provider.

## Capture signals

Off unless `ELR_DATASET_CAPTURE`. Pattern-based PII redaction (email, phone,
signature labels, optional workspace names) on ingest. Existing production
chat traces are unchanged.

- Accept / user dismiss (comment PATCH / DELETE)
- Heavy edit: open AI draft vs live field after a later chat turn or section save
- Sampled draft-producing turns at `ELR_DATASET_SAMPLE_RATE`
- Skip `already_present` and `superseded_by:*` — not user dismissals

`suggestion_decision` and `user_edited_after` attach to the producing
Langfuse trace when `traceId` is stored on the assistant row; otherwise the
producing chat session, then the report id (inline `/suggestions`).

## Langfuse testing (before or after merge)

Either order works. Measurement can land first so gold exists; or harness
can land first and you measure after. Do not turn on live capture or
`--experiment` unless you intend to write to the Langfuse project.

**Before merge (baseline — already partly done)**

1. `pnpm elr-eval -- --setup --sync-gold` — creates `elr-date-selection` (4)
   and `elr-prose-claims` (2). Public gold only; no customer drafts.
2. `pnpm elr-eval -- --list` — confirm item ids in Langfuse.
3. `pnpm elr-eval -- --judge --calibrate` — one Gemini 4 Neon pass (Vertex).
   Expect date_correctness and claim_fairness to match proposed labels.
   `gold-synthetic-fair-calibration` grounding may fail (draft says “six”
   records; cited page lists two) — resolve the gold text or keep the fail
   before treating TNR as a harness regression.
4. Do **not** run `--backfill --write` (copies customer drafts from the DB).
5. Do **not** set `ELR_DATASET_CAPTURE` or `ELR_JUDGE_UPLOAD` for this pass.

**After merge (harness or eval, whichever is second)**

1. Re-run `--judge --calibrate` on the same six gold ids. Compare to the
   baseline: vacuum-print and ISSUED-BY-QA stamps should still fail
   `date_correctness`; unbroken-traceability should still fail
   `claim_fairness`. A new pass on `claim_fairness` for the fair calibration
   case is the overclaim win; a new fail on vacuum-print is a harness miss.
2. Optional live check: one ELR Agent draft (qualification dates +
   calibration assessment) with capture still off; inspect the suggestion
   in-app, not Langfuse.
3. `--experiment` only with `ELR_JUDGE_UPLOAD=true` if you want those scores
   stored as a Langfuse experiment run.

**After both branches are in**

- Capture stays off until you choose to sample production. When you enable
  `ELR_DATASET_CAPTURE`, new items are seeds (`unreviewed`); they are not
  gold until labelled.
- Private overlays: `scripts/eval/elr-labels.local.json` (gitignored).
  `--judge` / `--calibrate` merge it; `--sync-gold` does not.

## Gold notes (open)

- Next PRQ due **29/06/26** is provisional (yearly cycle from SOP/DP/QA/014
  §7.17.17). MJ has not confirmed it. Not an exact-match gold answer.
- **06/03/26** (ISSUED BY QA stamp on PRQP-25-PR-001) is confirmed wrong.
- Public gold holds expected dates and synthetic overclaim prose, not
  customer drafts. Labels are `proposed_label` until a human verifies them.
