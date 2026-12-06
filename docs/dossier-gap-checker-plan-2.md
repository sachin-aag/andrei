# Dossier Gap Checker — plan 2: US (FDA), MDR, and what is left

Status: draft, 2026-12-06, refined with pstack's multi-phase-plan playbook and
principle skills (subtract before you add, model the domain, foundational
thinking, build the lever, sequence verifiable units, prove it works).
Follows [plan 1](dossier-gap-checker-plan.md): CP1–CP4 and all 17 Module 6
checks are built. **This file is the plan, not the code: nothing here is built
until you say go.**

## What changes

Plan 1 built an IVDR-only checker. Plan 2 makes the framework a first-class part
of the data model, then adds two frameworks on the same engine:

- **US (FDA)**: for IVDs first (same devices and mock dossier), medical devices
  later. A finding cites every framework it applies to (IVDR Annex I 20 *and*
  21 CFR 809.10).
- **MDR** (Regulation (EU) 2017/745) for medical devices.

Everything else not built moves to [Later](#later), so plan 1 stays a record.

### Settled by investigation (2026-12-06)

| Fact | Evidence | Consequence |
|---|---|---|
| IVDR is hard-coded in 8 modules | `IVDR_CLASSES` / `IvdrClass` / `IVDR_CATALOGUE` / `ivdr-catalogue-v1`: `catalogue/index.ts` 6, `scope.ts` 5, `catalogue.test.ts` 5, `scope-flags.ts` 4, `applicability.ts` 3, `slots.ts` 2, `dossier-scope-form.tsx` 2, `catalogue-types.ts` 1 | The foundation is a bounded refactor, not a rewrite |
| `scope.deviceClass` is read by 20 files, including two checks | `identity.ts` (C-04), `release2.ts:363` (`deviceClass === "C" \|\| "D"` → IVDR Art. 81 PSUR rule) | Framework rules are already scattered as conditionals; the scope union below removes that branch class |
| The checks write 35 requirement-ref lists by hand | `catalogueRefs: [...]` in `engine/checks/*` | MDR / US refs for shared checks come from one crosswalk table, not 35 more edits |
| `marketsUs` is read only by the scope form | `grep marketsUs src` | The box promises US coverage that does not exist; P0 fixes the promise now |
| Finding kind `format` has no producer | `engine/types.ts:60`, no check emits it | Delete it (P1); re-add with the check that needs it |
| The workbook already maps rows across frameworks | `mdrEquivalent` filled on 237 / 238 rows; `estar` column; 30-row `MDR_vs_IVDR` sheet | Seeds for the crosswalk and the MDR catalogue (P15) |
| The IVD mock dossier and answer key were authored by hand outside the repo | `__fixtures__/mock-dossier/` (DOCX + `answer-key.xlsx` from Drive) | US and MDR mocks need a generator (P6), or the key and documents drift |

### Decisions only you can make (product calls, no run settles them)

1. **Order:** US (track B) before MDR (track C)? Recommended: yes. Same devices,
   same mock dossier, smaller step. B and C are independent after track A, so
   they can also run in parallel.
2. **Who writes the planted issues** for the US and MDR mocks? I can generate
   the documents (P6) from a spec, but if I write both the planted issues and the
   checks, the eval is circular. Recommended: you (or an RA contact) write the
   issue list and the held-out set; I draft documents from it.
3. **US for IVDs only first** (track B), medical devices later (track E)?
4. **"Differs between markets"** (US-01): a US indication that differs from the
   EU intended purpose can be deliberate. Report it as low "confirm intended",
   or not at all?

## The domain model (P2–P4)

The framework becomes data, so checks stop branching on it.

```ts
type Framework = "ivdr" | "mdr" | "us";

type EuScope =
  | { regulation: "ivdr"; deviceClass: IvdrClass | null; classificationRule: string;
      ivrCodes: string[]; emdnCode: string; ivpCode: string; flags: IvdFlag[];
      legacy: IvdrLegacy }
  | { regulation: "mdr"; deviceClass: MdrClass | null;        // I, Is, Im, Ir, IIa, IIb, III
      classificationRule: string; emdnCode: string; flags: MdFlag[];
      legacy: MdrLegacy };                                     // Art. 120 as amended by 2023/607

type UsScope = {
  deviceClass: "I" | "II" | "III" | null;
  pathway: "510k" | "de_novo" | "pma" | "exempt" | null;
  productCode: string; regulationNumber: string;
  predicates: { kNumber: string; name: string; manufacturer: string }[];
  indicationsForUse: string; prescription: "rx" | "otc" | null;
  gudidDis: string[];
};

type DossierScope = SharedScope & { eu: EuScope | null; us: UsScope | null };
// SharedScope: manufacturer, SRN, trade name, Basic UDI-DIs, variants, NB,
// certificates, purpose, languages (unchanged fields)

function activeFrameworks(scope: DossierScope): Framework[];
```

- **Invalid states are unrepresentable:** no IVDR class on an MDR dossier, no
  US pathway without the US layer. `marketsEu` / `marketsUs` / a flat
  `deviceClass` go away (subtract).
- **Parse at the boundary:** `parseStoredScope` maps the old flat shape
  (`{ deviceClass, …, marketsUs }`) to `{ eu: { regulation: "ivdr", … }, us:
  marketsUs ? EMPTY_US : null }`. Stored dossiers and frozen snapshot scopes go
  through the same function; no migration (scope is jsonb).
- **Requirement refs:** `"<framework>:<id>"` strings in the existing
  `catalogue_refs text[]`; a bare ID parses as `ivdr:` (old rows). No migration.
- **Checks:** `CheckDefinition` gains `frameworks: Framework[]`. A shared check
  writes its IVDR refs as today; its MDR / US refs come from the **crosswalk**
  (one reviewed row per mapping, never by section number). A framework-specific
  check writes its own refs.
- **Catalogues:** `Record<Framework, Catalogue>`, each loaded from its own JSON;
  the snapshot stamps every active catalogue's version.

## Units in landing order

Each unit is one commit with its own evidence, small enough to review alone;
they stack on one branch per track and open as PRs at each checkpoint (your
grouped-checkpoint rhythm). **Review-gated** units change an interaction and
wait for your review before the next checkpoint closes.

```
trunk
 ├─ P0  US box "coming soon"            (independent, review-gated, ship now)
 ├─ P1  delete finding kind "format"     (independent)
 └─ P5  golden findings + perf baseline  (independent; gates everything below)
      ├─ P2 scope union ── P3 catalogues per framework ── P4 checks declare frameworks + crosswalk
      ├─ P6 mock-dossier generator      (independent of P2–P4)
      └─ P7 catalogue importer for any framework  (independent of P2–P4)
            ══ CP-A ══ (P2–P7 green, golden unchanged)
            ├─ Track B (US):  P8 → P9 → P10 → P11 → P12 → P13 → P14     ══ CP-B ══
            └─ Track C (MDR): P15 → P16 → P17 → P18 → P19 ══ CP-C ══ → P20 → P21 ══ CP-D ══
                              └─ Track E (US for devices, optional): P22, after B and C
```

Verification shorthand used below:

- **Golden:** `src/lib/dossier/engine/golden.test.ts` (P5). The IVD mock
  dossier's findings (fingerprint, kind, severity, citations, refs) equal the
  committed golden file. Any diff fails.
- **Live:** the scratch server on port 3200 (`andrei_dossier_e2e`, stub LLM),
  driven by Playwright or by hand.
- **Perf:** engine wall time on the IVD mock dossier with the replayed LLM
  (`scripts/eval/dossier-perf.ts`, median of 7), and LLM calls that miss the
  recording. The baseline is measured in P5 before anything changes. Fails at
  > 120 % of baseline time, or at any recording miss on the IVD mock.

### Track 0: subtract and baseline

#### P0: US box says "coming soon" (review-gated)
- [ ] Depends on: trunk
- [ ] Files: `src/components/dossier/dossier-scope-form.tsx`
- [ ] Change: the US checkbox is disabled, labelled "US (FDA): coming soon"
- [ ] Result: no one reads EU + US as US coverage
- [ ] Unit: scope form test asserts the box is disabled
- [ ] Live: Scope tab on a new dossier shows the disabled box and label
- [ ] Perf: n/a (no runtime path)

#### P1: delete finding kind `format`
- [ ] Depends on: trunk
- [ ] Files: `engine/types.ts`, `dto.ts` (kind label)
- [ ] Change: remove the unused kind; `format` comes back with the check that produces it (format repackaging, Later)
- [ ] Result: the kind list on cards and exports is only what checks emit
- [ ] Unit: `pnpm precommit`; Golden green
- [ ] Live: n/a (no visible change: no finding had this kind)
- [ ] Perf: n/a

#### P5: golden findings and perf baseline
- [ ] Depends on: trunk
- [ ] Files: `engine/golden.test.ts`, `__fixtures__/mock-dossier/golden-v1.json`, `golden-v2.json`, `scripts/eval/dossier-golden.ts` (regenerates on purpose only)
- [ ] Change: freeze today's IVD findings for v1 and v1 → v2; record the perf baseline in this file
- [ ] Result: every later unit proves "IVD behaviour unchanged" by a test, not by inspection
- [ ] Unit: golden test passes on trunk; deliberately editing one citation fails it
- [ ] Live: run S1 on port 3200, wall time recorded below
- [x] Perf: **baseline (2026-12-06, `pnpm exec tsx scripts/eval/dossier-perf.ts 7`):** engine median 267 ms on v1, 323 ms on v1 → v2, recording misses 0. Bound for later units: 320 ms / 388 ms, 0 misses

### Track A: frameworks, no behaviour change

#### P2: scope union, parse at the boundary
- [ ] Depends on: P5
- [ ] Files: `scope.ts`, `scope-extract.ts`, `catalogue/scope-flags.ts`, `catalogue/applicability.ts`, `catalogue/slots.ts`, `server/queue.ts`, `server/dossiers.ts`, `api/dossiers/[dossierId]/route.ts`, `dossier-header.tsx`, `dossier-list-view.tsx`, `dossier-scope-form.tsx`, `export/shared.ts`, `eval/mock-dossier.ts`, `eval/score-onboarding.ts`, `engine/checks/identity.ts`, `engine/checks/release2.ts`, `snapshot-diff.ts`
- [ ] Change: `DossierScope = Shared & { eu, us }` as above; old shape parsed at the boundary; the form still shows only IVDR fields
- [ ] Result: the 20 `deviceClass` readers read `scope.eu` through the union; `release2.ts`'s class C/D branch narrows on `regulation === "ivdr"`
- [ ] Unit: old flat scope → union → same applicability and slots; frozen snapshot scopes parse; Golden green
- [ ] Live: an existing dossier on the scratch DB opens with the same scope values; Run checks gives the same counts per check
- [ ] Perf: S1 within 120 % of baseline, 0 misses

#### P3: catalogues per framework
- [ ] Depends on: P2
- [ ] Files: `catalogue/index.ts`, `catalogue-types.ts`, `catalogue.test.ts`, `server/findings.ts`, `export/xlsx.ts`, `export/pdf.ts`, `dossier-findings-view.tsx`, `snapshot.ts` (version stamp)
- [ ] Change: `Record<Framework, Catalogue>`; refs `framework:id`, bare = ivdr; Requirement links carry a framework badge
- [ ] Result: a finding's requirement reads "IVDR · G-20.4.1(c)"
- [ ] Unit: `resolveCatalogueRef` resolves bare and prefixed refs; Golden green (refs compared after parsing)
- [ ] Live: a finding card shows the IVDR badge; XLSX Requirements column unchanged in content
- [ ] Perf: n/a (load-time only); Golden covers behaviour

#### P4: checks declare frameworks; crosswalk
- [ ] Depends on: P3
- [ ] Files: `catalogue/checks.ts`, `engine/run.ts`, `engine/context.ts`, `catalogue/crosswalk.ts`, `scripts/dossier/crosswalk-coverage.ts`
- [ ] Change: `frameworks` on each check; the engine runs checks for `activeFrameworks(scope)`; shared checks add MDR / US refs from the crosswalk
- [ ] Result: one switch decides which checks run per framework; the coverage script lists every ref the 35 sites use and its mapping per framework
- [ ] Unit: IVDR-only scope runs exactly today's 20 checks; Golden green; the coverage script runs in CI and prints unmapped refs (allowed to be non-empty until P15 / P10)
- [ ] Live: Run checks on the mock dossier, same counts
- [ ] Perf: S1 within 120 % of baseline, 0 misses

#### P6: mock-dossier generator (the lever)
- [ ] Depends on: P5
- [ ] Files: `scripts/dossier/generate-mock.ts`, `src/lib/dossier/eval/mock-spec.ts`, `__fixtures__/toy-dossier/spec.ts`
- [ ] Change: a spec (documents, sections, values, planted issues, near misses) → DOCX files + answer key JSON, so documents and key cannot drift
- [ ] Result: US and MDR mocks are specs you can read and edit, not hand-built files
- [ ] Unit: generating the toy spec twice is byte-identical; the generated key round-trips through `score-findings`
- [ ] Live: upload the generated toy zip on port 3200; it sorts into slots; its two planted issues are found (eval 2 / 2)
- [ ] Perf: n/a

#### P7: one catalogue importer for any framework
- [ ] Depends on: P5
- [ ] Files: `scripts/dossier/import-ivdr-catalogue.ts` → `import-catalogue.ts` (column map per framework)
- [ ] Change: the IVDR importer becomes framework-parameterised
- [ ] Result: `us-v1` and `mdr-v1` are imported by the same reviewed code path
- [ ] Unit: re-importing the IVDR sheet produces a byte-identical `ivdr-catalogue-v1.json`
- [ ] Live: n/a
- [ ] Perf: n/a

**CP-A gate:** `pnpm precommit` green, Golden unchanged, dossier E2E 14 / 14,
perf within bounds. You check: the IVDR badge on findings, the "coming soon"
box, and the toy dossier eval. Your decision: order of B and C, and who writes
the planted issues.

### Track B: US for IVDs

#### P8: scope form for EU + US (prototype first, review-gated)
- [ ] Depends on: CP-A
- [ ] Files: throwaway prototype in the scratchpad (not committed), then `dossier-scope-form.tsx`, `scope.ts` (`UsScope` fields live), `scope-extract.ts` (US pre-fill)
- [ ] Change: two or three throwaway layouts of the scope form with a US section, behind one switcher; you pick; then the real form
- [ ] Result: the US box is enabled again and opens the US fields
- [ ] Unit: US scope validation (K-number format, product code three letters)
- [ ] Live: tick US, fill the fields, reload, values persist; pre-fill offers values from a 510(k) summary
- [ ] Perf: n/a

#### P9: US slots and classification
- [ ] Depends on: P8
- [ ] Files: `catalogue/slots.ts`, `classify/slot-rules.ts`, `classify/classify.test.ts`
- [ ] Change: 510(k) summary or statement, Form 3881, SE comparison, cover letter / eSTAR, US labelling, truthful and accurate statement, performance summaries, software and cybersecurity (software flag); active only with `us`
- [ ] Result: a US document lands in its slot; an EU-only dossier shows no US slots
- [ ] Unit: classification of each generated US document by filename and first page
- [ ] Live: upload the US mock (P11) and work the queue
- [ ] Perf: classification time per file within 120 % of the IVD average

#### P10: `us-v1` catalogue and crosswalk rows
- [ ] Depends on: P7, P8
- [ ] Files: `catalogue/source/us-catalogue-v1.xlsx`, `catalogue/us-catalogue-v1.json`, `catalogue/crosswalk.ts`
- [ ] Change: rows for 21 CFR 809.10 labelling, 807.87 / 807.92 contents, UDI / GUDID, eSTAR sections; crosswalk rows for the shared checks; marked draft (RA review pending)
- [ ] Result: crosswalk coverage for US has no unmapped ref on a shared check
- [ ] Unit: every row has a source ref, link and applicability; coverage script: 0 unmapped US refs for shared checks
- [ ] Live: n/a
- [ ] Perf: n/a

#### P11: US mock (generated)
- [ ] Depends on: P6, decision 2
- [ ] Files: `__fixtures__/mock-us/spec.ts`, generated DOCX and answer key
- [ ] Change: a 510(k) set for the IVD mock device with the planted issues and held-out set you wrote
- [ ] Result: an eval target for US checks that I did not choose
- [ ] Unit: generator determinism; key schema
- [ ] Live: upload with the IVD mock on port 3200
- [ ] Perf: n/a

#### P12: US rule checks
- [ ] Depends on: P9, P10, P11
- [ ] Files: `engine/checks/us.ts`, `catalogue/checks.ts`, tests
- [ ] Change: US-02 predicate identical everywhere; US-03 product code, regulation number, class; US-05 GUDID = label UDI-DI = variant table; US-07 Rx / OTC statement; shared checks cite US refs
- [ ] Result: US findings with CFR citations beside IVDR ones
- [ ] Unit: each check on generated passages; Golden green for EU-only (US checks do not run)
- [ ] Live: US mock: every planted rule issue found, no near miss hit
- [ ] Perf: S1 on the US mock within 120 % of the IVD baseline

#### P13: US model-assisted checks
- [ ] Depends on: P12
- [ ] Files: `engine/checks/us.ts`, `engine/prompts.ts`, `llm-recording-us.json`
- [ ] Change: US-01 indications for use across 3881 / summary / labelling (reuses C-05 extraction; market difference per decision 4); US-04 809.10 element checklist; US-06 performance claims (reuses C-11 / C-12 extraction); US-09 software level and cybersecurity
- [ ] Result: the full US report on the mock
- [ ] Unit: replayed recording; quote guard on every citation
- [ ] Live: US mock eval: planted issues found, held-out issues reported separately, precision noted
- [ ] Perf: LLM calls per snapshot recorded; 0 misses on replay

#### P14: eSTAR view and export (review-gated)
- [ ] Depends on: P13
- [ ] Files: `dossier-readiness.tsx`, `export/xlsx.ts`, `export/pdf.ts`
- [ ] Change: US-08 completeness per eSTAR section; findings and slots ordered by eSTAR; eSTAR column in the XLSX
- [ ] Result: a US reviewer reads the dossier in eSTAR order
- [ ] Unit: export test for the eSTAR column
- [ ] Live: Overview shows eSTAR sections with gaps first
- [ ] Perf: n/a

**CP-B gate:** gate green, Golden unchanged, US mock eval reported. You test
the US flow end to end. Your decision: finding wording; keep or drop the
market-difference finding.

### Track C: MDR

#### P15: `mdr-v1` catalogue (seeded by script, then authored)
- [ ] Depends on: CP-A
- [ ] Files: `scripts/dossier/seed-mdr-catalogue.ts`, `catalogue/source/mdr-catalogue-v1.xlsx`, `catalogue/mdr-catalogue-v1.json`, `catalogue/crosswalk.ts`
- [ ] Change: the seed script turns `mdrEquivalent` + `MDR_vs_IVDR` into a draft sheet; rows are then completed from EUR-Lex (Annex I GSPR with Chapter III at section 23, Annexes II / III, Art. 61 + Annex XIV, Art. 32, Art. 18); crosswalk rows for shared checks; marked draft
- [ ] Result: coverage script: 0 unmapped MDR refs for shared checks
- [ ] Unit: row schema; every seeded row either completed or removed (no stubs)
- [ ] Live: n/a
- [ ] Perf: n/a

#### P16: MDR scope (review-gated)
- [ ] Depends on: P15
- [ ] Files: `scope.ts` (`regulation: "mdr"` live), `scope-flags.ts` (`MdFlag`), `dossier-scope-form.tsx`, `catalogue/applicability.ts`
- [ ] Change: choose IVDR or MDR at dossier creation; MDR classes, Annex VIII rules (22), flags (implantable, sterile, measuring, reusable surgical, active, software / Rule 11, drug-device, Annex XVI, tissue), routes (Annex IX / X / XI), Art. 120 legacy dates
- [ ] Result: an MDR dossier's scope form shows only MDR fields
- [ ] Unit: applicability per MDR class and flag
- [ ] Live: create an MDR dossier, fill and confirm the scope
- [ ] Perf: n/a

#### P17: MDR slots and classification
- [ ] Depends on: P16
- [ ] Files: `catalogue/slots.ts`, `classify/slot-rules.ts`, tests
- [ ] Change: CEP / CER, PMCF plan and report, SSCP, implant card, biological evaluation, sterilisation validation, software (IEC 62304), shelf life / ageing, usability, PMS report (class I) / PSUR (IIa+)
- [ ] Result: MDR documents land in MDR slots
- [ ] Unit: classification of each generated MDR document
- [ ] Live: upload the MDR mock (P18), work the queue
- [ ] Perf: classification time within 120 % of the IVD average

#### P18: MDR mock (generated)
- [ ] Depends on: P6, decision 2
- [ ] Files: `__fixtures__/mock-mdr/spec.ts`, generated DOCX and key
- [ ] Change: a class IIb or III implantable, sterile device dossier (so M-04 … M-09 apply) with planted issues, near misses and a held-out set you wrote
- [ ] Result: an MDR eval target
- [ ] Unit: generator determinism
- [ ] Live: upload on port 3200
- [ ] Perf: n/a

#### P19: carry-over checks on MDR
- [ ] Depends on: P17, P18
- [ ] Files: `engine/checks/*` (framework narrowing where a rule is IVDR-specific, e.g. Art. 81 → Art. 86), `engine/extract/gspr.ts` (`parseGsprRows`) for MDR numbering, tests
- [ ] Change: C-01 … C-05, C-07, C-08, C-09, C-13, C-14, C-15, C-16, LBL, COMP, SLOT run on MDR with MDR refs; C-06, C-10, C-11, C-12, C-17 do not
- [ ] Result: identity, revision and GSPR findings on the MDR mock cite MDR
- [ ] Unit: GSPR parser on MDR rows (23.4 etc.); Golden green
- [ ] Live: MDR mock: carry-over planted issues found
- [ ] Perf: S1 on the MDR mock within 120 % of the IVD baseline

**CP-C gate:** you create an MDR dossier, upload the mock, see it sorted and
the carry-over findings. Your decision: is the MDR slot taxonomy right?

#### P20: MDR checks, clinical and materials
- [ ] Depends on: CP-C
- [ ] Files: `engine/checks/mdr.ts`, `engine/prompts.ts`, `llm-recording-mdr.json`
- [ ] Change: M-01 claims in IFU / SSCP / labelling are in the CER; M-02 CER covers every indication, variant and user group; equivalence names the device and (III / implantable) data access, Art. 61(5); M-03 PMCF present or justified; M-04 SSCP for III / implantables consistent with CER and IFU; M-05 materials = biological evaluation materials, contact type and duration, CMR / endocrine disruptors > 0.1 % w/w justified and labelled (Annex I 10.4)
- [ ] Result: the clinical half of the MDR report
- [ ] Unit: replayed recording; quote guard
- [ ] Live: MDR mock eval for M-01 … M-05
- [ ] Perf: LLM calls recorded; 0 misses on replay

#### P21: MDR checks, product
- [ ] Depends on: P20
- [ ] Files: `engine/checks/mdr.ts`, tests
- [ ] Change: M-06 sterile claim and method = sterilisation validation (class Is); M-07 shelf life = ageing study, lifetime = risk file / CER; M-08 software version = software docs, Rule 11 class; M-09 implant card and patient information (Art. 18); M-10 measuring accuracy = metrology evidence (class Im, Annex I 15)
- [ ] Result: the full MDR report
- [ ] Unit: each check on generated passages
- [ ] Live: full MDR mock eval: found / held-out / precision
- [ ] Perf: S1 within 120 % of the IVD baseline

**CP-D gate:** gate green, Golden unchanged, MDR eval reported. Your decision:
ready for an MDR design partner (after RA review of `mdr-v1`)?

### Track E: US for medical devices (optional)

#### P22: 21 CFR 801 and device applicability
- [ ] Depends on: CP-B, CP-D
- [ ] Files: `us-catalogue-v1` rows, US checks' applicability
- [ ] Change: 801 labelling rows; US checks that apply to devices run on MDR + US dossiers
- [ ] Result: an MDR + US dossier
- [ ] Unit / Live / Perf: as P12–P13 on an MDR + US mock

## What stays unproven

- **The premise.** Nothing here shows a design partner needs US or MDR next
  rather than the items that block any real dossier (EU-region AI, compliance,
  a held-out real dossier; see Later). That is your call before CP-A closes.
- **Regulatory correctness.** `us-v1`, `mdr-v1` and the crosswalk are our
  reading until an RA expert reviews them; reports mark them draft.
- **Eval independence.** Generated mocks only test what the spec plants. If the
  issue specs are not written independently of the checks (decision 2), the
  scores are an upper bound, as the IVD 40 / 40 is.
- **Scale.** Perf is measured on mocks of a dozen documents, not a real
  hundreds-of-files dossier.

## Risks

| Risk | Mitigation |
|---|---|
| The scope refactor (P2) changes IVD behaviour silently | Golden test (P5) on every unit; perf bound; E2E 14 / 14 at CP-A |
| Joining frameworks by section number gives wrong citations | Separate catalogues; cross-framework refs only through crosswalk rows; coverage script |
| Catalogue rows written without RA review | Marked draft in reports; review before a design partner relies on them |
| Scope form grows for EU + US | Prototype first (P8), show fields only for active frameworks, pre-fill from documents |
| US and EU indications legitimately differ | Decision 4; low "confirm intended" at most |

## Later

Everything not built from plan 1, with its release where plan 1 gave one.
Italics: our reading where plan 1 only named the item.

### Before any real customer dossier (blocking)

- **EU-region AI endpoints** with no retention (checks call Gemini on Vertex
  `global`; decision D5).
- **Compliance prerequisites:** a GDPR data processing agreement mirroring
  Art. 28(3); a published sub-processor list; a no-training clause; the Part 11
  position confirmed by RA / legal (analysis copies, no e-signatures in v1).
- **Catalogue v1 expert review** by an IVD RA expert.
- **A held-out design-partner dossier**: the IVD mock's 40 / 40 is an upper bound.

### Release candidates

| Item | Release | What it does |
|---|---|---|
| Read-only SharePoint and Drive connectors | R2 (plan 1, open question 7) | Pull dossier files from the customer's SharePoint or Drive instead of a zip |
| Family UI (device families) | R3 ("families need no migration") | One dossier covering several devices by Basic UDI-DI, using `deviceScope` |

### Unassigned

| Item | What it does |
|---|---|
| NB / FDA finding object and response pack | *Import an NB deficiency list or FDA AI letter, track each question as a finding, assemble the response* |
| N/A justification drafting | *Draft the reason a GSPR or catalogue row does not apply* |
| Format repackaging | *Rearrange the dossier into the structure an NB or submission expects*; brings back the `format` kind (P1) with its checks |
| Validation pack | *Evidence the tool itself is validated, for the customer's QMS* |
| Lifecycle calendar | *Due dates for PSUR, PER / CER updates, certificate renewals* |
| Multi-client workspace | *One account running dossiers for several clients (consultancies)* |
| NB sampling view | *Which devices an NB would sample per IVR or EMDN + IVP group* |
| Legacy .doc / .xls conversion | Read old binary Office files |
| Biocompatibility link | Feed the ISO 10993 document type (biocompatibility branch: standalone, 47 files, 27 commits behind main) into the MDR biological-evaluation slot and M-05 |

### Quality gaps in what is built

- **Section-by-section extraction.** Whole-document extraction drifts when a
  changed document is re-read (C-12 after the MD-011 fix). Extract per section,
  cached by section text.
- **AI fallback for unclassified files.** Classification is rules only.
- **PDF fixes.** Word only. Options: ask for the Word source, or an annotated
  PDF (highlight + note, no edit of the controlled PDF).
- **A flipped inconsistency fixes only the cited documents.** Checks cite one or
  two references; fixing every holder needs the checks to cite all of them.
- **Flipped AI-drafted fixes need a live model**: the recording covers the
  check's own direction only.

### Open decisions carried from plan 1

- Does CP4 (tracked-change fixes) count toward R1? (Releases are check groups
  today; `main` carries no release tag; `package.json` is 0.1.3.)
- Access model: owner + admins + explicit grants, or every workspace member with
  the right role?
- One holder report per dossier (proposed) or per user?
- IVR (Reg. (EU) 2017/2185) and EMDN level-3 / IVP code lists for the scope pick
  lists (placeholders today).
