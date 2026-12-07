# Tracked-apply duplication: fix plan

Status: commits 1–4 built on `fix/tracked-apply-ranges` (2026-12-07); live check pending. Originally planned, against `main` 61c1b04. Written with pstack's
multi-phase-plan and bug-fix playbooks. It builds on the 7 Dec analysis
(problem, history, and the `applySuggestionOps` sketch).

Decisions (you, 2026-12-07):
- A redraft in tracked mode shows a word-level diff.
- Repairing damaged reports is out of scope (an edge case with few users).
- The prompt-version bump is OK.
- The Biological Evaluation Plan chat log comes from the demo Neon project.

## What changes

Tracked Apply stops striking the whole field. It marks only the words that
changed, and everything that reads a field's meaning ignores text that was
already deleted. That removes the 2^N growth, the resurrected deletions, and
the ambiguous anchors.

The 3–4 week consolidation of seven write paths is **not** part of this plan.
It goes in [Later](#later), with a trigger for when to start it.

### Domain rule

A tracked field is **live text plus revision history**: accepted
inserts/deletes, which the app never resolves and which export as
`w:ins`/`w:del`.

- **Readers** that plan, locate, evaluate, prompt, freeze `suggestionBase`, or
  hash see `liveView(field)`, which keeps block structure and drops
  accepted-deleted text.
- **Writers** (tracked persist) and the **exporter** see history.
- **Oracle:** `liveView(applyTracked(x, c)) == applyFinal(liveView(x), c)`,
  and the new marks cover only the changed ranges.

### Settled by prototype (throwaway vitest on 61c1b04, not committed)

| Question | Run | Result |
|---|---|---|
| Is the 2^N mechanism real in the merge + persist path, without the UI? | Field after a tracked redraft (struck header, inserted paragraph); 4 tracked "add a sentence" cards via `mergeField` + `persistMergedAsTrackedChange` | Bytes ×3.1 / ×8.6 / ×21.8 / ×53.0. Paragraph copies 2/4/8/16. Struck header copies 2/4/8/16. Anchor text 455 → 4011 chars. **Perf baseline below.** |
| Does merging on a live view fix the plan? | Same field; `mergeField(liveView, liveView, liveView + sentence)` | One `insert_block` op at `d.2`, `clean`. No headers in the merge. Block ids still align with the real doc, because a fully deleted block stays as an empty block |
| Why does the preview also strike everything? | Same run | That `insert_block` is classified `rewrite`, and `injectMergePreview` (`resolve-merge.ts:126`) falls back to the whole-field strike for any rewrite. So **every "add a paragraph" card previews as a whole-field strike**, in every document type |
| Do the LLM readers see deleted text? | Read `stripSuggestionMarksFromDoc` (`rich-text.ts:614`) | Yes. It drops the mark and keeps the text, so eval, chat, and suggestion prompts read struck text as live. This is how the QA518-BIO-020 card's `suggestionBase` came to hold deleted headers |

### One PR, four commits

Branch `fix/tracked-apply-ranges` from main. **One PR**, because no part is
useful alone:
- `liveView` without range marks still doubles the field.
- Range marks without `liveView` still merge deleted text.
- The preview and the redraft both reuse the same new helper.

Commits land in order, so the failing repro sits before the fix in history.
There is one review gate, at the end, because the preview and redraft look
changes.

| # | Commit | Turns green |
|---|---|---|
| 1 | Golden tests as `it.fails`: the stacking repro, a 3-card Apply all, an oracle over existing `accept-suggestion` / `resolve-merge` fixtures, and a human-pending-insert fixture | nothing (all fail on main) |
| 2 | `liveView()` for every reader: `normalizeFieldForPlan`, `flattenForAnchor` (offset map past hidden runs), eval and prompt cleaning, the `suggestionBase` freeze, and `evaluationContentHash`. Bump the generic document's `promptVersion` | anchor and planner cases; chat and eval no longer see struck text |
| 3 | `buildTrackedDiffDoc` (block-aligned by `planFieldDiff` ids; word diff inside `replace_block`; tables fall back to a per-block strike) used by `persistMergedAsTrackedChange`, plus the growth tripwire (refuse a write larger than `2 × old + insert`, keep the card open) | the remaining golden cases; **fixes the duplication** |
| 4 | The preview and the redraft use the same helper (`pending` for preview): `injectMergePreview`'s rewrite and fallback paths, `tiptap-section-field.tsx:1355`, `accept-suggestion.ts:243`, and `apply-redraft.ts`. Delete `buildRedraftPreviewDoc` | an added paragraph previews as one green paragraph; a redraft shows a word diff |

If you dislike the new preview or redraft look at the review gate, drop
commit 4. Commits 1–3 still fix the bug.

Files: `src/lib/tiptap/live-view.ts` and `tracked-diff.ts` (new),
`src/lib/suggestions/{diff-plan,locator,resolve-merge,accept-suggestion,apply-redraft,bulk-suggestions}.ts`,
`src/lib/tiptap/{rich-text,redraft-preview}.ts`, the `suggestionBase` freeze
site, `src/lib/ai/evaluation-content-hash.ts`, the generic `promptVersion`,
`src/components/report/tiptap-section-field.tsx`, tests,
`e2e/suggestion-accept.spec.ts`. #518 rebases onto this branch.

### Verification

- [ ] **Unit:**
  - the golden file (all `it.fails` flipped)
  - `live-view.test.ts` and `tracked-diff.test.ts`, covering each op kind,
    `replace_block` inside a block that already holds a deleted run, and
    the table fallback
  - new cases in `locator`, `diff-plan`, `resolve-merge`, and
    `evaluation-content-hash`
  - `redraft-preview-editor.test.tsx` for accept and reject round-trips
- [ ] **Live** (dev server, demo pack, generic Document):
  1. Agent: "rewrite this section". Apply.
  2. Agent: "add a sentence". Apply.
  3. Do 3 more add cards, then **Apply all**.
  4. Export to DOCX.

  **Pass:**
  - One struck header and one copy of each paragraph.
  - An added paragraph previews as only that paragraph.
  - Dismiss leaves the field byte-identical.
  - Word shows separate revisions.
  - In an investigation report (final mode), the add-paragraph preview is
    no longer a whole-field strike.

  A Playwright case seeds the comment through the API, since stub chat
  can't create the card.
- [ ] **Perf:**
  - **Field size:** the golden probe against the ×53.0 / 16-copy trunk
    baseline. **Pass:** copies = 1 and per-card growth is linear.
  - **Preview render time on a 70 KB field:** measure trunk first. **Fail**
    above 1.5× trunk.
- [ ] **Review gate:** you check the preview and redraft look before merge.

## As built (2026-12-07)

| Commit | What landed | Change from the plan |
|---|---|---|
| b93499e7 | Golden repro (`tracked-stack.test.ts`), 10 cases expected to fail on main | The human-pending-insert case also failed on main: the human's insert was duplicated |
| c32adbf7 | `liveView` in `normalizeFieldForPlan`, `flattenForAnchor`, `richJsonToPlainText`; generic prompt v5 | Those three serializers cover every reader (chat reads through `flattenForAnchor`, eval and prompts through `richJsonToPlainText`), so the freeze site and content hash needed no change |
| b7c2da0e | `buildTrackedDiffDoc` behind `persistMergedAsTrackedChange` | **Growth tripwire dropped.** The bug-fix playbook: a safety net that only "might help" does not ship. The stacking tests show linear growth |
| 871b506d | Preview fallback, redraft preview and tracked redraft Apply use the builder; `buildRedraftPreviewDoc` deleted | A table or list whose shape changes (row or item added or removed) strikes and reinserts that block, because Accept and Reject drop only fully marked *top-level* blocks. Struck blocks come before inserted ones |

BEP double rewording (from the demo DB, 7 Dec): two cards on the same
sentence, applied 68 ms apart in tracked mode. Now the first lands as a word
diff and the second merges as a conflict that changes nothing. **Still
open:** that conflicted card is marked `resolved`, on purpose, to avoid the
Apply-all leftover loop (`accept-suggestion.ts`, the "Conflict still wrote
the compatible operations" comment). A card that changed nothing should
probably be dismissed with a reason instead. This is the lifecycle item
under Later.

## Later

| Item | Starts when | Note |
|---|---|---|
| Same-anchor double rewording | Chat log for the Biological Evaluation Plan run is in hand (`chat_messages` + `comments` + `document_revisions` in the demo Neon project) | Diagnose before planning. Today's code keeps two cards by design (#233, #238) |
| Multi-card preview (single-card since May) | This PR merged | The first consumer of several cards' ops in one pass. Start `applySuggestionOps` here, if anywhere |
| Consolidating the 7 write paths | Multi-card preview shows the shared op layer pays off | Path by path behind the oracle tests (the analysis's §2.7 order) |
| Repairing QA518-BIO-001/010/020 | Not planned (your call: an edge case) | The commit-3 tripwire stops new damage. History restore still works by hand |

## What stays unproven

- **`replace_block` offset mapping past hidden deleted runs inside one block.**
  The prototype covered only `insert_block`. This is the main risk in commit 3,
  and its unit cases target it first.
- **Tables and atoms.** These use the block fallback. It is bounded, but
  not word-level.
- **Real incident data.** The golden fixture is modelled on QA518-BIO-020
  from the analysis, not exported from the demo DB. The local `DATABASE_URL`
  is a different Neon DB (no QA518 rows).
- **Prompt-version bump.** It invalidates cached evals for generic documents.
  You accepted that.
