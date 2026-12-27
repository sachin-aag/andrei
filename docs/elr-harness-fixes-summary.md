# ELR harness fixes — planned scope

Planned scope for branch `cursor/elr-harness-fixes` (cut from latest GitHub main), separate from the eval infrastructure branch `cursor/elr-eval-infrastructure`.

There is **no** printed / derived / unclear write-time declaration — not on dates, and not on other numbers. Unclear is already a placeholder (or `ask_user`). The failure to fix is **several printed values on one page** that could fill the same labelled cell.

## 1. Candidate disambiguation (labelled cells)

When the cited page has **more than one** date, identifier, or quantity that could fill a labelled cell, persist only the value next to the matching label (with a short alias list: Date Completed ↔ Effective Date / Approval Date). If it is still ambiguous, leave a placeholder — do not take the first hit on the page.

This is the same mechanism for dates and for other labelled numeric/ID cells. It is **not** a three-way ontology on free prose.

Prompt side: completed means the report’s approval or effective date; copy-issue stamps, printer dates, test printouts, and form revision dates are never that cell.

## 2. Review period first

The review period is set on the title page (`draft_identity`) **before** any dated ELR section is drafted. If attachments support more than one period, the agent asks. Dated tables are not filled against a blank title page.

## 3. Three Review checks

1. If the cited page has multiple candidate values for a labelled cell, the saved value must match the label (or the cell stays blank).
2. A value that is not printed on the page (next due from SOP/DP/QA/014 §7.17.17, same class as other calculated quantities) is checked as arithmetic, not cited to a page that does not print it. Not a date-pair rule.
3. Blank fields are flagged instead of filled with an invented value.

These flag for the engineer and do not rewrite.

## 4. Calibration closer rewrite

Drafting guidance no longer demands a scrap / downtime closer “even when the answer is none.” Assessments say what the reviewed records show, with the count. Uncited **zero product scrap**, **unbroken traceability**, and whole-year “no errors” language is stopped.

## 5. One hardcoded cross-field check

Next PRQ due date must **agree** across the title page, the qualification table, and the narrative. That is a closed product-owned identity, not a model-emitted graph.

## 6. Measurement layer (eval branch)

Gold cases and the LLM-as-judge from `cursor/elr-eval-infrastructure` are the **measurement layer** used to verify these production changes. They are not themselves the production prompt or Review-check change.

### Langfuse testing — before or after merge

Either order is fine. Eval infra can merge first so gold already exists; or this harness can merge first and you measure after. Commands live in `docs/elr-eval.md`. Do not enable `ELR_DATASET_CAPTURE` or `ELR_JUDGE_UPLOAD` unless you intend to write to Langfuse.

**Before merge (baseline)**

1. `pnpm elr-eval -- --setup --sync-gold` then `--list` — four date items, two prose items.
2. `pnpm elr-eval -- --judge --calibrate` — one Gemini 4 Neon pass. Date and claim-fairness labels should match; `gold-synthetic-fair-calibration` grounding may fail (draft says “six”, page lists two) — fix gold or accept that fail before using TNR as a harness signal.
3. Skip `--backfill --write` (customer drafts).

**After this harness merges**

1. Re-run `--judge --calibrate` on the same six ids. Vacuum-print and ISSUED-BY-QA should still fail date_correctness; unbroken-traceability should still fail claim_fairness.
2. Optional: one live ELR Agent draft (qualification dates + calibration assessment) with capture off; check the suggestion in-app.
3. `--experiment` only if `ELR_JUDGE_UPLOAD=true`.

When both branches are in, capture can stay off. Enabling it writes unreviewed seeds, not gold.
