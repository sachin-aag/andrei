# Dossier Gap Checker — implementation plan

Status: draft, 2026-12-01. Branch: `feat/dossier_analysis`.

Sources: *Gap Checker – End-to-end implementation plan* (PDF, repo root),
*Module 2 – Dossier onboarding* and *Module 6 – Addressing the gaps* (PDFs, repo
root), the synthetic mock dossier and
answer key, and the public test-document index (Drive, see [Test data](#test-data)).
Every threshold below is the hypothesis those documents state, not a measured
number.

## 1. What we are building

An overlay on the dossier the customer already has. They upload an IVDR class B/C
technical file (dozens to hundreds of PDF/DOCX files), confirm how each file was
sorted, and get a cited completeness and cross-document consistency report. When
they upload revised files, the checker re-runs, closes the findings the new
versions fixed, and flags regressions. Nobody we track claims that last step
(closing a finding on re-upload).

It is **not** a system of record, an eQMS, or a technical-file generator. In v1
there is no write-back into customer systems and no e-signatures.

### Principles carried from the source documents

- **Hybrid detection.** The LLM extracts structure from prose and tables. Rules
  decide pass/fail wherever the answer is a match (IDs, revisions, dates,
  numbers). Every finding stamps the rule-set version, prompt version and model ID.
- **Reproducible.** Temperature 0, JSON-schema outputs, an LLM cache keyed by
  (passage hash, prompt version, model). Re-running a frozen snapshot gives the
  same findings.
- **People decide.** Low-confidence classifications go to a confirmation queue.
  Needs-expert findings and "accept risk" need a named reviewer. Nothing
  auto-closes except through re-upload verification.
- **Verbatim citations.** Every quoted passage on a finding must exist character
  for character in the cited document version.
- **No single green score.** A missing item shows what was searched.

## 2. Product shape

### Navigation

A new top-level **Dossiers** entry in the app shell, next to Reports, gated by
a new customer-pack flag `dossiersEnabled` (on for `demo` first). It follows the
existing `insightsEnabled` pattern in `src/lib/customers/packs.ts` and
`src/components/layout/app-shell.tsx`. Pack flags only, no feature flags (per
CLAUDE.md).

### Screens

| Route | Purpose |
|---|---|
| `/dossiers` | List of dossiers (device, class, NB, last snapshot, open findings by severity) and **New dossier** |
| `/dossiers/[id]` | Overview: snapshot banner, NB-readiness summary, counts per check, no single score |
| `/dossiers/[id]/documents` | Folder tree (the customer's layout) plus document register (doc ID, title, current rev, slot, status) and the "could not read" list |
| `/dossiers/[id]/queue` | Confirmation queue, **the first screen after upload** (Module 2: it builds trust): low-confidence, multi-slot, duplicate, version-conflict and out-of-scope cases; missing / N/A with reason |
| `/dossiers/[id]/scope` | Scope form (§3a), asked **before** files are read; pre-filled from an uploaded DoC / certificate when available |
| `/dossiers/[id]/findings` | Finding list grouped by check, then the finding card: side-by-side cited passages, reference value, actions |
| `/dossiers/[id]/matrix` | Requirement × document matrix (needs the Catalogue v1 import) |
| `/dossiers/[id]/snapshots` | Labelled snapshots ("NB submission 2026-03") and diffs (S1 → S2: closed / still open / new / reopened; files and revisions changed; scope changes) |

Every slot shows one of four distinct states: **present**, **missing**,
**not applicable (reason)**, **unclassified**. Unclassified files never count as
evidence.

### The core object model

```
Dossier ──┬── DossierFolder (tree; mirrors the uploaded layout)
          ├── DossierDocument  (logical controlled document, e.g. ND-LB-201 "IFU")
          │     └── DossierDocumentVersion (one uploaded file → attachment asset; rev, date, hash)
          ├── DossierScope     (reference values for the checks)
          └── DossierSnapshot  (frozen: which version of each document + versions of rules/catalogue/prompts/models)
                ├── ExtractedField  (typed value + verbatim passage, per document version)
                └── Finding  (check, severity, citations, state, stable fingerprint)
```

The split between a **logical document** and its **file versions** is what makes
the fix loop work. Uploading `07_ND-LB-201_Instructions_for_use_v2.docx` adds a
version to ND-LB-201 instead of a new document. The next snapshot then compares
like with like.

## 3. Architecture

### Reuse

| Need | Existing code |
|---|---|
| File storage, hashing, malware scan, validation | `attachment_assets`, `src/lib/attachments/upload-*`, `validate-*`, `finalize-staged-bytes.ts` |
| PDF/DOCX extraction, OCR, tables, page identifiers | `runDocumentIngest`, `document_pages` (incl. `identifiers[]`), `document_tables`, `document_outline_spans` |
| Hybrid keyword + vector retrieval | `src/lib/attachments/retrieval.ts` (`searchReportDocuments`, `readDocumentPage`) |
| Ingest without a user-visible report | `ensureVaultIngestHolderReport` (`src/lib/reports/ensure-vault-ingest-holder.ts`): a hidden report satisfies the ingest FKs |
| Folder tree UI | Vault / library (`build-tree.ts`, `library-folders.ts`, `library-drop-files.ts`) |
| Zip-bomb guard | `src/lib/attachments/zip-safety.ts` |
| Severity, finding card patterns, "show in document" | `src/lib/review/` (`severity.ts`, `finding-card.ts`, `locate.ts`) |
| Deterministic checks alongside LLM checks | Design-verification `check()` criteria |
| Audit trail, attestations | `recordAuditEvent`, `recordElectronicSignature` (`src/lib/audit/`) |
| Citation grounding | Chat citation guard (only retrieved pages can be cited) |
| Word tracked changes | `src/lib/export/narrative-to-docx-xml.ts` (`w:ins` / `w:del`) |
| Eval harness pattern | `pnpm retrieval-eval` / `pnpm chat-eval` (dry-run, replay, GCS-backed fixtures) |

### Ingest anchoring

`document_pages`, `document_chunks` and related tables require a `report_id`. Each
dossier gets **one hidden holder report** (`documentType: generic_document`,
metadata `{ dossierIngestHolder: true, dossierId }`), the same way the vault
anchors vault-only ingest. Every dossier document version is an
`attachment_assets` row linked into the holder through `report_attachments`. Ingest,
page budgets, retrieval and previews then work unchanged. Holder reports must
stay out of report lists, search, Insights and counts (the vault holder already
needs this, so reuse its filter).

### New code layout

```
src/lib/dossier/
  catalogue/          check registry (C-01..C-17), slot taxonomy, Catalogue v1 rows (versioned)
  classify/           identity extraction (doc ID / title / rev / date), slot classifier, version matching
  extract/            typed field extraction (LLM, JSON schema, cached) + normalisers
  checks/             one module per check; pure functions over extracted fields → findings
  snapshot/           freeze, fingerprint, diff (verified / still open / new / reopened)
  findings/           persistence, state machine, citation guard
  server.ts           runners + DB; ui.ts for client-safe DTOs / labels (same split as src/lib/review)
src/app/dossiers/…    pages
src/app/api/dossiers/ routes
scripts/dossier-eval.ts
```

### Data model (Drizzle, `src/db/schema/index.ts`)

| Table | Key columns | Notes |
|---|---|---|
| `dossiers` | id, ownerId, name, regime (`ivdr`), deviceClass, holderReportId, status, createdAt, deletedAt | One per device / dossier |
| `dossier_access` | dossierId, userId, role | R1: owner + admins + explicit grants (open question §9) |
| `dossier_folders` | id, dossierId, parentId, name | Mirrors the upload layout |
| `dossier_documents` | id, dossierId, docNumber, title, deviceScope (Basic UDI-DIs / UDI-DIs it covers), currentVersionId | Logical controlled document. `deviceScope` is in the schema now so families (R3) need no migration |
| `dossier_document_versions` | id, documentId (nullable until grouped), assetId, folderId, relativePath, extraPaths[] (exact duplicates), filename, revision, issueDate, status, approver, sha256, readState (`ok` / `unsupported` / `encrypted` / `failed`), docControlConflicts jsonb | One per uploaded file. Filename vs header conflicts are surfaced, never guessed |
| `dossier_slot_assignments` | id, versionId, slotKey, sectionAnchor (null = whole file), confidence, method (`rule` / `llm` / `user`), evidenceQuote, state (`auto_accepted` / `queued` / `confirmed` / `rejected`), confirmedBy/At | Multi-label: one file can fill several slots (PEP + PER in one file), one slot can need several files |
| `dossier_slot_status` | dossierId, slotKey, state (`missing` / `not_applicable`), reason, setBy/At | Only for slots with no confirmed assignment. N/A always needs a reason |
| `dossier_scope` | dossierId, fields jsonb, sourceVersionIds, confirmedBy/At | Reference values for C-01..C-04, C-15 |
| `dossier_doc_number_patterns` | dossierId, pattern, slotKey, learnedFrom | Learned from confirmations within this dossier/customer only, never across customers |
| `dossier_snapshots` | id, dossierId, seq, label, versionIds[], slotAssignmentIds[], fileHashes, ruleSetVersion, catalogueVersion, promptVersions jsonb, modelIds jsonb, createdBy, createdAt | Immutable. New uploads change the working state, never a frozen snapshot |
| `dossier_extracted_fields` | id, versionId, fieldType, subjectKey, rawValue, normalizedValue, unit, pageNumber, quote, charStart/End, promptVersion, modelId | Keyed by version, so unchanged documents carry over to S2 at no cost |
| `dossier_findings` | id, snapshotId, dossierId, checkId, fingerprint, severity, kind (`missing` / `inconsistent` / `na_without_reason` / `format`), method (`rule` / `llm` / `user`), message, referenceValue, citations jsonb, state, reviewerId, reviewedAt, resolution, ruleSetVersion, promptVersion, modelId | One object; NB/FDA sources come later (`source` column) |
| `dossier_llm_cache` | key (passage hash + prompt version + model), output jsonb | Reproducibility; modelled on `math_extraction_cache` |

**Finding fingerprint.** checkId + fieldType + subjectKey + the sorted set of
logical document IDs involved, never the values. Re-upload verification depends
on it: if a fingerprint is in S1 but absent in S2, the finding is verified. If it
is present in both, it is still open. If it is new in S2, it is new (or a
regression). If a verified fingerprint comes back, the finding is reopened.

**Finding states.** `open` → `confirmed` / `rejected` (reviewer) / `accepted_risk`
(named reviewer + reason, mandatory for needs-expert) → `verified` (only via a
later snapshot) / `reopened`.

### AI and hosting

- Gemini through the existing gateway / Vertex code paths. Extraction:
  temperature 0, JSON schema, cached. One structured call per document version
  per field family (identity, intended purpose, specimens, analytical performance,
  …), not per check.
- **EU boundary (D5).** Pin Vertex to an EU region for both the generation and
  extraction locations, and pin model IDs. Confirm before any design-partner
  dossier is uploaded.
- Langfuse traces per pipeline step. Audit events per pipeline step
  (`dossier_uploaded`, `dossier_snapshot_frozen`, `dossier_finding_reviewed`, …).

## 3a. Onboarding (Module 2)

Flow: **scope form (~10 min) → upload → parse → classify (rules, then LLM) →
confidence gate → human queue (~30 min) → freeze snapshot → first report.** Target
(hypothesis): same working day, ≤ 45 min of customer time.

### Scope form fields

| Field | Why | Cross-check |
|---|---|---|
| Manufacturer name, SRN | Economic operator on DoC and certificate | DoC, labels, certificate |
| Basic UDI-DI(s) in scope | **Scope key**; the NB samples one Basic UDI-DI | Same value on DoC, certificate, every document (C-01) |
| UDI-DI per variant (catalogue no., trade name) | TD must hold an up-to-date UDI list | Variant table, labels (C-02, C-03) |
| Class + classification rule | Drives applicability (PSUR vs PMS report, SSP, NB route) | Rule rationale document exists (C-04) |
| IVR code(s) (class B) / EMDN level 3 + IVP code (class C) | NB sampling group (MDCG 2019-13 rev.1) | Pick list; device description |
| Device flags: self-test, near-patient, CDx, sterile, software/instrument, biological material, single/multiple use | Turn catalogue rows on and off | IFU, intended purpose (C-07) |
| Conformity assessment route | Which NB checks apply | Class + flags |
| NB name/number, certificate number(s) + expiry | Admin slots, expiry clock | Read from the uploaded certificate (C-15) |
| Legacy status + dates | Art. 110 deadlines, "no significant change" condition | Directive certificate or self-declared DoC date |
| Markets (EU only / also US) | Turns on FDA slots later | — |
| Dossier purpose (initial submission, NB sampling, change, annual update, answer to findings) | Report emphasis | — |
| Submission language(s) | IFU per language | IFU/label languages present |

Family scope (which Basic UDI-DIs share which documents) is modelled through
`dossier_documents.deviceScope` but surfaced in the UI in R3. Changing a scope
field re-runs the affected checks on the working state ("fix a wrong scope field
and see the report update").

### Slot taxonomy (v1, 28 slots)

Stored as versioned config in `src/lib/dossier/catalogue/slots.ts`, each slot with
its Catalogue v1 row ID(s) and IMDRF IVD ToC heading. Several Catalogue column
values were truncated in the PDF and are filled in from the imported Sheet (§3b).

| Group | Slots |
|---|---|
| Admin (5) | Dossier index / ToC · NB application form · NB certificate(s) · NB findings / deficiency list · FDA AI request letter / response |
| Identity (5) | Device description · Basic UDI-DI and UDI-DI register / variant list · Intended purpose · Qualification and classification rationale · Accessories, previous generations |
| Labelling (4) | Labels · IFU (per language) · EU declaration of conformity · SSP |
| Design and manufacturing (2) | Design, critical ingredients, algorithm · Manufacturing description and sites |
| GSPR (1) | GSPR checklist |
| Risk (1) | Benefit-risk analysis; risk management plan, file and report |
| Verification (3) | Analytical performance reports (by characteristic) · Specimen stability; device stability · Software V&V; sterilisation; biological origin; combination use |
| Performance evaluation (4) | PEP · Scientific validity report · Clinical performance report / CPSP / study reports · PER |
| Post-market (3) | PMS plan · PMPF plan / evaluation report · PMS report (A, B) / PSUR (C, D) |
| *(extra, not scored)* | **QMS / not TD**: SOPs, QMS records, training. Kept for reference |

Notes from Module 2:
- Certificates, NB findings and FDA AI letters have no Catalogue row yet. Add
  `LA-` rows for them.
- Electrical safety/EMC, usability and cleaning have no Annex II heading. They go
  under Verification with a device-flag tag.
- Applicability per slot comes from class + flags (e.g. PSUR only for C/D,
  software V&V only with the software flag). An inapplicable slot is not shown as
  missing.

### Classification pipeline

1. **Rules (cheap, explainable):** folder path and filename keywords; doc-number
   patterns (learned per customer from confirmed files); title-page phrases ("EU
   declaration of conformity", "Performance evaluation report"); eQMS export
   headers (Qualio ID/title/version/effective date).
2. **LLM classifier:** given title page, ToC, first sections and rule hints,
   returns slot(s), section anchors per slot, device scope named, doc-control
   fields, and an **evidence quote** per choice (verbatim-checked).
3. **Confidence:** combines rule agreement, LLM self-score and field validation
   (doc number matches the customer pattern; Basic UDI-DI is a scoped value).
   Hypothesis: **auto-accept ≥ 0.9** (still editable), **queue 0.5–0.9**,
   **unclassified < 0.5**.
4. **Queue** sorted by impact: core slots first (PER, GSPR checklist, risk
   report, DoC, IFU). Batch actions for obvious groups.
5. **Learn** confirmed doc-number patterns and folder conventions as rules for
   later uploads, within the customer only.

| Edge case | Handling |
|---|---|
| Multi-purpose file (PEP + PER; PMS plan containing the PMPF plan) | Several slots, each with a section anchor. Completeness uses the section, not the file |
| IFU used as the device description | Classify as IFU and raise a finding (mdc common issue) |
| Missing slot | "missing" in the report. N/A only with a reason |
| Several revisions of one document | Group by doc number. The newest effective revision is current, others are history. Queue when dates or status conflict |
| Exact duplicate (same hash) in two folders | Keep one version, record both paths |
| Near-duplicate (different hash, same doc number + revision) | Queue: likely a re-export or an uncontrolled copy |
| Document for another device (Basic UDI-DI / name not in scope) | Queue as "out of scope?" |
| Filename vs header revision conflict (mock: IFU file rev C, index says D) | Surface on the version and queue it. Never guess |

### Parsing additions over today's ingest

Today's ingest gives page transcripts, tables, outline spans and identifiers. The
dossier adds:
- **Doc-control block extraction:** doc number, revision, issue/effective date,
  status, owner, approver, from header/footer, title page, filename and export
  header.
- **DOCX tracked changes left in:** flag the version, and read it "as accepted"
  for checks.
- **Signature/approval blocks:** approver, role, date, signed yes/no. Nice-to-have in P4.
- **Accepted inputs v1:** DOCX, PDF (text + scanned), XLSX/CSV, PNG/JPG/TIFF, nested
  zips. Legacy `.doc`/`.xls` go on the "could not read" list for now (conversion is
  a later decision).

### Submission-format findings (kind `format`)

mdc rejects `.docx`, zips with unnecessary subfolders, and over-long file names.
We accept Word for analysis but report these as `format` findings against the
snapshot.

## 3b. Requirement catalogue (Catalogue v1)

Source: Drive sheet *Andrei Health – IVDR Requirement Catalogue v1* (Module 1
deliverable, built 16 Nov 2026, **v1 DRAFT, not expert-reviewed**). It is our own
work, so it is committed to the repo as versioned data.

| Tab | Rows | Use in the engine |
|---|---|---|
| `IVDR_Catalogue` | 235 | One row per checkable requirement: ID (`G-*` Annex I GSPR, `T-*` Annex II, `P-*`/`PE-*` Annex III/XIII, `LA-*` linked artefacts), source ref + EUR-Lex link, requirement text, **dossier slot / expected document**, evidence type, **applicability conditions**, **check type** (Presence / Content / Consistency), **cross-doc links**, MDR equivalent, IMDRF IVD ToC mapping, eSTAR mapping, standards hook, notes |
| `Side_by_side` | 47 | Annex II/III vs IMDRF IVD ToC Ed.4 vs eSTAR. Confirms the design choice: **our own canonical dossier model, with Annex II, IMDRF and eSTAR as views over it** |
| `Class_Applicability` | 12 | Class A–D obligations (e.g. PSUR for C/D instead of a PMS report; PER at least annually for C/D). Drives slot applicability |
| `Applicability_Tags` | 18 | `ALL`, `CLASS A–D`, `SELF-TEST`, `NPT`, `COMP-DX`, … and how to derive each from scope/intended purpose. Maps onto the scope-form device flags |
| `MDR_vs_IVDR` | 30 | Keep for the R3 MDR catalogue ("never join MDR and IVDR rows by section number") |
| `Sources` | 18 | Provenance; carried into release notes |

**Import:** `scripts/import-ivdr-catalogue.ts` reads an XLSX export of the sheet
(all tabs) and writes `src/lib/dossier/catalogue/ivdr-catalogue-v1.json` plus a
generated type. `catalogueVersion` (e.g. `ivdr-v1-2026-11-16`) is stamped on every
snapshot. Re-importing a new sheet version is a reviewed PR, never a runtime
fetch.

**How the engine uses it:**
- **Slots ↔ requirements.** Each catalogue row's "dossier slot" maps to one of the
  28 slots (a mapping table reviewed once in P0). Completeness = applicable
  `Presence` rows whose slot has no confirmed evidence.
- **Applicability.** Row conditions + `Class_Applicability` + tags evaluated
  against the scope form. Inapplicable rows are hidden, not reported missing.
- **Findings cite requirements.** Every finding links to catalogue row IDs, as the
  answer key does (`T-1.1(b)`, `G-20.4.1(w)`, `PE-B.5.2`), plus the IVDR source ref.
- **Cross-doc links** say which C-xx checks a row feeds. **Consistency** rows are
  the backlog for checks beyond C-01..C-17.
- Add the Module 2 `LA-` rows for NB certificates, NB findings and FDA AI letters,
  and the "QMS / not TD" slot, in our JSON. These are flagged as Andrei additions
  until the sheet itself is updated.

## 4. Check registry

From Module 6. **R** = release. Method: **rule** = deterministic comparison of
extracted values; **llm** = LLM-assisted judgement (reported, never auto-closed if
needs-expert). Counts are the planted issues in the mock dossier answer key.

| ID | Check | Documents compared | R | Method | Mock issues |
|---|---|---|---|---|---|
| C-01 | Basic UDI-DI identical everywhere | DoC, SSP, device description, GSPR header | 1 | rule | 2 |
| C-02 | UDI-DI list = variant table = label UDI carriers | UDI list, variant table, labels | 1 | rule | 2 |
| C-03 | Device and variant names consistent | DoC, label, IFU, device description | 1 | rule (+ normaliser) | 1 |
| C-04 | Class and rule consistent | DoC, classification rationale, SSP | 1 | rule | 2 |
| C-05 | Intended purpose elements agree | Device description, IFU, PEP/PER, SSP, risk analysis | 1 | llm extract → element-wise rule | 3 |
| C-06 | Specimen types agree with evidence | IFU, device description, specimen studies, PER | 1 | llm extract → rule | 3 |
| C-07 | Intended user and self-test / near-patient status | Device description, IFU, label | 1 | llm extract → rule | 1 |
| C-08 | Indications, contraindications, target population | SSP, IFU, PER, risk file | 2 | llm, needs expert | 1 |
| C-09 | Residual risks appear as warnings and limitations | Risk management report, IFU, SSP | 2 | llm, needs expert | 2 |
| C-10 | Interfering substances in IFU = interference study | IFU, analytical specificity report | 2 | llm extract → rule | 1 |
| C-11 | Analytical performance claims match reports | IFU, APR(s), PER, SSP | 1 | llm extract → numeric rule | 4 |
| C-12 | Clinical performance claims match reports | IFU, CPR, PER, SSP | 2 | llm extract → numeric rule + arithmetic | 1 |
| C-13 | GSPR checklist pointers and N/A reasons | GSPR checklist vs every document | 1 | rule (pointers) + llm (N/A reason quality) | 4 |
| C-14 | Cited revisions are current | Any "doc X rev Y" cross-reference vs the register/index | 1 | rule | 4 |
| C-15 | DoC matches NB and certificate | DoC, NB certificate, application | 1 | rule | 3 |
| C-16 | PMS → PSUR → PER → SSP chain and dates | PMS plan, PSUR, PMPF report, PER, SSP | 2 | rule (dates) + llm | see key |
| C-17 | Metrological traceability consistent | Traceability report, IFU, SSP | 2 | llm extract → rule | see key |

The answer key also has `COMP` (single-document completeness) and `LBL` (label vs
IFU storage condition) items. In total, 29 of the 40 planted issues are R1.

**Where each check is built:**

| Phase | Checks |
|---|---|
| P5 (CP2) | Completeness per catalogue row / slot, `COMP`, C-13, C-14 |
| P6 (CP2) | C-01..C-07, C-11, C-15, `LBL` |
| P6b (CP2b, optional) | Release 2: C-08, C-09, C-10, C-12, C-16, C-17 |

**Normalisers must canonicalise, not fuzz-match.** The near-miss controls require
`10.0` = `10`, `FVU` = `first-void urine`, `15.09.2026` = `2026-09-15` and
`−25/−15 °C` = `−25 °C to −15 °C`. The planted issues require `CTNG-O1` ≠
`CTNG-01` (letter O vs zero) and `CTNG-1` ≠ `CTNG-01`. Identifiers are compared
exactly after whitespace and Unicode normalisation only.

## 5. Test data

| Set | Where | Use | Repo? |
|---|---|---|---|
| Mock dossier (SYNTHETIC): 13 v1 DOCX + 4 v2 DOCX, fictional NeckarAmp CT/NG class C | Drive: *Gap checker mock dossier (SYNTHETIC)* (zip + v1/v2 folders) | Gold set: 40 planted issues, 13 near-miss controls, 19 closures in v2, 1 regression (R-01), 1 consequential C-14 finding | **Yes**: synthetic and ours. Commit under `src/lib/dossier/__fixtures__/mock-dossier/` |
| Answer key | Drive: *Gap checker mock dossier – answer key (SYNTHETIC)* (tabs: Issues, Near-miss controls, v2 changes, Documents, Truth values) | Converted to `answer-key.json` for the eval harness | Yes |
| Public real-world documents: MS1–MS6 matched sets + REF (42 PDFs) | Drive: *Gap checker public test documents* (+ index sheet) | Extraction/classification stress at real size; cross-jurisdiction comparisons; NB guidance for finding wording | **No**: manufacturer copyright (L3), internal testing only. Mirror to the eval GCS bucket like `retrieval-eval` |

**Onboarding metrics (Module 2, hypotheses).** Scored by the same harness
against a per-file slot/metadata label set. For the mock dossier we write
`slot-labels.json` from the index's Annex mapping in P0.

| Metric | Target |
|---|---|
| Precision of auto-accepted file→slot assignments | ≥ 97% |
| Auto-accept rate (files skipping the queue) | ≥ 70% |
| Slot macro-F1 after confirmation | ≥ 0.90 |
| False-missing rate (required slot "missing" although a document exists) | ≤ 2%, the most damaging to trust |
| False-present rate | ≤ 3% |
| Metadata exact match: doc number / revision / date / approver | ≥ 95 / 95 / 90 / 85% |
| Current-revision accuracy | ≥ 98% |

Hold out whole dossiers when tuning, never single files from a dossier we tuned on.

**Scoring (from the answer key).** Recall = planted issues found / 40. A hit must
name the right documents and the right conflicting values. Precision counts any
finding on a near-miss control as a false positive. Report per check, never as
one average. Targets: rule checks P ≥ 0.95 / R ≥ 0.95; LLM-assisted P ≥ 0.85 /
R ≥ 0.80; needs-expert report only.

**v2 scenario (the differentiator).** Ingest v1 → S1, then upload the four v2
files → S2. Expected:

- 19 findings verified
- MD-005 and MD-010 still open
- R-01 (CT LoD 10 → 100 IFU/mL in IFU rev E) appears as a new High finding
- GSPR rows 4, 11 and 20.1 still cite IFU rev D, so C-14 fires
- zero silent reopenings

## 6. Delivery: checkpoints

Work is grouped into **four checkpoints**. Each P inside a checkpoint is one
commit on `feat/dossier_analysis`, with its own unit tests, and `pnpm precommit`
green. Between checkpoints I keep going without stopping. **At each checkpoint I
stop, run the automated gate, and hand over a manual test script.** You test in
the browser and make the decision listed before the next checkpoint starts.

Everything ships behind `dossiersEnabled` (demo pack only).

| Checkpoint | Commits | What you can do at the end |
|---|---|---|
| **CP1 — Onboard a dossier** | P0–P4 | Create a dossier, fill the scope, upload the mock zip, see it sorted into slots, work the confirmation queue |
| **CP2 — First report** | P5–P6 | Freeze S1 and read cited completeness + R1 consistency findings; confirm / reject / accept risk |
| **CP2b — Release-2 checks** (optional) | P6b | The six remaining Module 6 checks on the same S1 report, if wanted before a design-partner demo |
| **CP3 — Close the loop, share the report** | P7–P8 | Upload v2, freeze S2, see closures / still-open / regression; overview, NB-readiness, matrix, XLSX/PDF export, attestation |
| **CP4 — Tracked-change fixes** | P9 | Download a patched customer DOCX, open it in Word, re-upload, see the finding verified |

### CP1 — Onboard a dossier (P0–P4)

| Commit | Scope |
|---|---|
| **P0** Fixtures, catalogue, harness | Mock dossier v1/v2 DOCX + `answer-key.json` + `slot-labels.json`; catalogue import (§3b) → `ivdr-catalogue-v1.json`, catalogue-slot → 28-slot mapping, applicability evaluator; `checks.ts` and `slots.ts` registries; `pnpm dossier-eval` (per-check scoring, near-miss false positives, v2 table, onboarding metrics; `--replay`) |
| **P1** Entity + nav | Schema + migration (`dossiers`, `dossier_access`, `dossier_folders`, `dossier_documents`, `dossier_document_versions`, `dossier_slot_assignments`, `dossier_slot_status`, `dossier_scope`, `dossier_doc_number_patterns`); `dossiersEnabled` flag + nav entry in `app-shell.tsx`; `/dossiers` list + create, `/dossiers/[id]` shell with tabs; CRUD API, access checks, audit events; hidden holder report filtered out of report surfaces |
| **P2** Upload | Files / folder (relative paths → folders) / zip (`zip-safety`, nested zips); asset + holder link → existing ingest; exact-duplicate collapse; live count, per-file status, "could not read" list |
| **P3** Scope form | §3a fields, IVR / EMDN+IVP pick lists (placeholders), legacy table, device flags → slot applicability; optional pre-fill from DoC / certificate with a citation per field |
| **P4** Register, classification, queue | Doc-control extraction (+ filename-vs-header conflicts); index document as register; rules → LLM classification with evidence quote, section anchors and the 0.9 / 0.5 gate; grouping by doc number + current revision; duplicates / near-duplicates / out-of-scope; queue UI (batch confirm/move, pick revision, missing / N/A with reason); learned doc-number patterns |

**Automated gate (I run before handing over):** precommit green; `pnpm
dossier-eval` reports the onboarding metrics on the mock dossier (all 13 v1
documents identified with the right slot(s) and doc control); E2E spec for create
→ scope → upload zip → queue, with stubbed ingest; other packs show no nav entry.

**You test:**
1. Demo pack: **Dossiers** appears in the nav. Create "NeckarAmp CT/NG".
2. Fill the scope form from the answer key's Truth values (or let it pre-fill
   from the DoC, then correct it).
3. Upload `Gap_checker_mock_dossier_SYNTHETIC.zip`. Watch the live count and
   check the folder tree matches the zip.
4. Queue: the IFU "file rev C vs index rev D" conflict is there. Confirm a batch.
   Move one file to another slot. Mark one slot N/A with a reason, and check that
   N/A without a reason is refused.
5. Slot view: four distinct states (present / missing / N/A / unclassified). The
   PSUR slot shows for class C. Change the class to B and the PMS report slot
   appears instead.
6. Switch to the MJ pack locally: no Dossiers nav entry.

**Your decision at CP1:** Is the slot taxonomy and the queue the right shape for
an RA/QA user? Should the scope form be shorter for a first run? Any slot or
classification behaviour to change before checks are built on top.

### CP2 — First report (P5–P6)

| Commit | Scope |
|---|---|
| **P5** Snapshot, completeness, C-13, C-14 | `dossier_snapshots` + freeze with label and version stamps; completeness per applicable catalogue row / slot, `COMP`, IFU-as-device-description, submission-format findings; C-14 revisions vs register; C-13 GSPR pointers + N/A reasons; `dossier_findings` + fingerprints; findings tab + basic card |
| **P6** Extraction + R1 checks | `dossier_extracted_fields` + `dossier_llm_cache`; field families (identity, classification, intended purpose, specimens, user, analytical performance, NB/certificate) with canonicalising normalisers; C-01..C-07, C-11, C-15, `LBL` (label vs IFU storage and handling, same extracted fields); verbatim citation guard; full finding card (side-by-side passages, reference value, catalogue row IDs, confirm / reject / accept risk with named reviewer) |

**Automated gate:** `pnpm dossier-eval` on v1 against the §5 targets, reported
per check (rule checks P/R ≥ 0.95, LLM-assisted P ≥ 0.85 / R ≥ 0.80), zero
findings on near-miss controls. I report the actual numbers and any check below
target rather than tuning silently.

**You test:**
1. Freeze S1 with a label. Banner shows rule-set / catalogue / model versions.
2. Overview counts per check (no single score). Open MD-001 (DoC Basic UDI-DI
   missing a zero) and MD-002 (letter O vs zero in the SSP): both passages quoted
   with requirement IDs.
3. Open MD-011 (rectal swab claimed in IFU without evidence): IFU, APR, PER, RMF
   and SSP passages all cited.
4. Spot-check near-misses: nothing on "10.0 vs 10 IFU/mL", "FVU", or the date
   format difference.
5. Confirm one finding, reject one, and accept risk on one (the reviewer name is
   required).
6. A missing slot says what was searched.

**Your decision at CP2:** Is finding quality and wording good enough to show a
design partner? Which checks need tuning? Do the confidence and severity
thresholds feel right? **Do we build CP2b (release-2 checks) before CP3, or go
straight to CP3?**

### CP2b — Release-2 checks (P6b, optional)

Only if chosen at CP2. Same finding card, snapshot and eval as P6.

| Commit | Scope |
|---|---|
| **P6b** Release-2 checks | C-08 indications / contraindications / population and C-09 residual risks → IFU warnings (LLM, always "needs expert", never auto-closed); C-10 interfering substances IFU vs interference study; C-12 clinical performance claims vs reports (numeric + arithmetic); C-16 PMS → PSUR → PER → SSP chain and dates; C-17 metrological traceability |

**Automated gate:** `pnpm dossier-eval` per check against the same §5 targets;
needs-expert checks report precision only. Zero findings on near-miss controls.

**You test:** open the planted C-08 / C-09 / C-10 / C-12 issues from the answer
key and check that each is cited from both sides and that the needs-expert ones
are labelled as such.

**Your decision at CP2b:** Are the needs-expert findings useful, or noise
without an RA reviewer?

### CP2 / CP2b — as built (2026-12-04)

| Commit | What landed |
|---|---|
| `0609e628` P5 | Check engine (`src/lib/dossier/engine/`), snapshots + findings (migration 0076), SLOT / COMP placeholders / C-13 / C-14, Findings tab |
| `edbf22d2` P6 | Rule checks C-01–C-04, C-07, C-15, LBL; LLM extraction (intended purpose, specimens, performance claims) for C-05, C-06, C-11; LLM judgements for C-13 N/A reasons and the PMPF element checklist (COMP) |
| `462055fa` P6b | C-08, C-09, C-10, C-12, C-16, C-17 |

**Design decisions made while building**

- **One pure engine.** `runDossierChecks(ctx)` takes the current revision of every document, the confirmed scope, the index register and slot states, and returns findings with verbatim citations. The app (`server/snapshot.ts`), the eval (`pnpm dossier-eval --live-checks`) and the unit tests run the same code.
- **Rules first, the model only reads.** Identifiers, class / rule, NB / certificate / CE, storage temperatures, cross-references, GSPR rows, risk-control rows and placeholders are regex and table parsing. The model is used for three extraction families and four narrow judgements; a rule always makes the comparison.
- **Citation guard.** Every extracted value carries a quote; a quote not found in the document drops the value. Findings never cite paraphrased text.
- **Cache instead of `dossier_extracted_fields`.** LLM outputs are cached in `dossier_llm_cache`, keyed by family + prompt version + model + passage hash, so an unchanged document is read once across snapshots. Rule extraction is cheap and recomputed. Prompt versions live in `engine/prompts.ts` and are stamped on each snapshot.
- **Replayable eval.** `llm-recording.json` holds the Gemini outputs for the mock dossier. The eval, unit tests and E2E (`ALLOW_TEST_STUB_DOSSIER_LLM`) replay it; `--record` refreshes it.
- **Model.** `gemini-3.7-flash` on Vertex `global` (the same path as chat deep), temperature 0, budget-gated, usage recorded as `dossier_checks`. The EU-region requirement (D5) is still open: confirm before a design-partner dossier.
- **SLOT is its own check.** A missing required document is a dossier-level finding (it says what was searched); the answer key does not plant these, so the eval reports them separately.
- **Ownership rule for population.** C-05 compares the testing population across the device description, IFU, PEP and PER; the SSP's population belongs to C-08.
- **Review carries over.** A finding's review (confirmed / rejected with reason / risk accepted by a named person) carries to the next snapshot through its fingerprint (check + field + subject + deviating documents, never values).

**Result on the mock dossier (tuning set, not held out)**

| | |
|---|---|
| Planted issues found | 40 / 40 (release 1: 29 / 29) |
| Precision | 100% (no finding outside the answer key) |
| Near-miss controls hit | 0 of 19 |
| v1 → v2 scenario | 42 / 42 (19 closures verified, open issues still open, R-01 and the consequential C-14 new) |
| Repeatability | Identical scores on two fresh Gemini runs |

The rules were written while looking at this dossier, so these numbers are an upper bound. The real test is a held-out design-partner dossier.

**After the CP2 test run (2026-12-04)**

- Checks run on a confirmed scope only (409 otherwise; the Findings tab links to Scope).
- An AI read that errors or returns nothing usable is recorded on that check's run ("2 of 9 AI reads failed …"), and the check's rule findings still report. Before, C-13 and COMP lost their rule findings on a model error, and an empty answer looked like "nothing found".
- A snapshot left on "running" past 6 minutes (route timeout or restart) is marked failed.
- Earlier snapshots open from a picker on the banner, read-only; reviews happen on the latest. An unlabelled snapshot is just "S2".
- A citation never quotes a bare heading: absence findings quote the start of the section searched (`excerpt`).
- Scope: saving compares against the locked row, so a late draft save can no longer clear a fresh confirmation. Pre-fill never overwrites a typed value; it offers the document's value ("Use this" / "Use all"). Out-of-scope queue warnings are re-checked against the current scope.

### CP3 + CP4 — as built (2026-12-05, one checkpoint)

CP3 and CP4 were combined into one checkpoint at the user's request.

| Commit | What landed |
|---|---|
| P7 | Snapshot diff by fingerprint: verified (with the closing revision), still open, new, reopened, no longer raised (rejected); documents revised / added / removed; scope changes; legacy significant-change flag (Art. 110(3)). Snapshots tab; New / Reopened badges on findings |
| P8 | Overview readiness per Annex II / III area (no score); Matrix tab (Catalogue v1 rows that apply × current documents); XLSX + PDF gap report incl. GSPR checklist export; password-re-authenticated "reviewed" attestation with a content hash (migration 0077); dossier audit trail CSV |
| P9 | "Draft a fix" on a confirmed finding: choose the reference, preview, download a copy of the customer's own DOCX with Word tracked changes (w:del / w:ins / deleted table row) by "Andrei (AI-drafted)" and a comment marking AI-generated text (Art. 50(2)). Identifiers are replaced by rule; other fixes are drafted by the model and guarded (span must exist and be unique, no value that is not in the reference, an unsupported claim may be removed or stated as a limitation, never reworded). The other direction (changing evidence to match a claim) is never offered |

**Decisions made while building**

- **Documents are sorted inside the engine** (doc number, then filename), so finding messages and citation order no longer depend on load order. Needed for deterministic patch-draft caching; rule set bumped to `dossier-rules-2026-12-05.1`.
- **Attestation records the review state, it does not require it.** A snapshot can be attested with findings still unreviewed; the statement says how many. Reviewing a finding afterwards shows the attestation as out of date.
- **The patched copy keeps the document's revision.** The customer sets the next revision in Word before uploading; a re-upload with the same revision still becomes the current version.

**Gates**

- v1 → v1+v2 diff: all 19 closures verified, open issues still open, R-01 and the GSPR C-14 new, nothing reopened (`snapshot-diff.test.ts`).
- Patch scripts: every recorded draft (MD-011, SSP CT LoD, label storage, DoC trade name) applies with no skipped edit; untouched paragraphs are byte-identical (`docx-patch.test.ts`, `patch-verify.test.ts`).
- MD-011 fix → re-read IFU → checks: verified, nothing new, no rule finding changed. **Known weakness:** re-reading the changed IFU re-runs the model's whole-document performance extraction, and the result for sections that were not edited can change between runs. The recorded run dropped the IFU's NG clinical specificity claim (C-12, 99.9% vs ND-PE-602's 99.8%), so it showed as "verified"; the CP3+CP4 QA run on the preview read it from the patched IFU but had missed it in the earlier snapshot, so it showed as "new". Either way it is the same planted v1 issue, not something the fix caused. Extraction per section (not per document), cached by section text, would contain this; not built.

### After the CP3 + CP4 run: working copies and the Viewer (2026-12-06)

- **Apply, don't download, per fix.** Draft a fix now ends in **Apply fix**: the
  edits go into the document's working copy (`dossier_staged_fixes`, migration
  0078). A later fix on the same document is drafted against the text the
  earlier fixes left, so several fixes combine (`patch/compose.ts`): replayed in
  order on paragraph text, one tracked change per paragraph against the original,
  with one comment naming every finding it resolves. A fix whose text is gone
  (an earlier fix it built on was removed) is left out whole and shown as such;
  a fix for an older revision shows as outdated. A finding's applied fix is
  matched by fingerprint, so it survives a new snapshot of unchanged files.
- **Viewer tab.** Opens any current document with the app's existing attachment
  preview (pdf.js for PDFs, sandboxed HTML for Word / spreadsheets). The Word
  preview gained a tracked-changes mode (`docxWithVisibleTrackedChanges`):
  insertions, deletions, deleted table rows and the AI comment render. "With
  fixes / As uploaded" toggles; Download saves the version shown.
- **PDFs.** Fixes are drafted for Word files only. A PDF in the dossier is
  viewable, and its findings stay findings. Options if customers mostly send
  PDFs: ask for the Word source; or an annotated PDF (highlight + note with the
  proposed text, no edit of the controlled PDF). Not built.
- **Findings default to All**, not To review.

### Finding kinds and reviewer choice (2026-12-06)

- **Kind tag.** Each finding card shows its kind next to severity
  (Inconsistency, Missing, Incomplete, Unsupported claim, Outdated reference,
  N/A without reason, Format), with a one-line hint; also in the PDF report and a
  Kind column in the XLSX. `format` is declared but no check produces it yet.
- **The reviewer chooses which side is right** (`patch/choices.ts`). Draft a fix
  became **Choose & fix**; the check's own assumption is preselected.
  - Inconsistency: one option per value, with the documents that say it. Taking
    the flagged document's value drafts a fix in every *cited* document that
    disagrees (one staged fix per finding and document). C-01 / C-03 / C-04 also
    say to correct the scope.
  - Unsupported claim: remove the claim (fix), or keep it pending evidence (no edit).
  - Outdated reference: update the citation, or keep the older one on purpose. A
    file's own revision vs the index: upload the indexed revision, or correct the
    index. Andrei never rewrites a document's own revision number.
  - The decision is kept on the finding (`dossier_findings.resolution`, migration
    0079), audited (`dossier_finding_resolved`), carried across snapshots, and
    shown on the card. Switching choice removes fixes made for the other side.
- **Known limits.** A check cites one or two reference documents, so a flip
  fixes only those; uncited documents holding the old value surface as findings
  on the next run. A flipped AI-drafted fix needs a live model (the recording
  covers the check's own direction only; rule fields such as UDI-DI and trade
  name work anywhere).

### CP3 — Close the loop, share the report (P7–P8)

| Commit | Scope |
|---|---|
| **P7** Re-upload + diff | Upload into an existing dossier → match by doc number → new versions → freeze S2; fingerprint diff (verified / still open / new / reopened, linked to the closing version); diff view (files, revisions, scope changes, finding deltas); legacy "significant change" flag |
| **P8** Views, export, attestation | Overview, NB-readiness (by Annex II/III area), consistency view; requirement × document matrix from the catalogue; XLSX + PDF gap report, GSPR checklist export; "reviewed" attestation via the e-signature machinery; audit export |

This checkpoint pairs the differentiator (verification on re-upload) with what
a design partner would take away (the report). That makes CP3 the
**demo-ready** point.

**Automated gate:** the v2 scenario passes exactly (19 verified, MD-005 and MD-010
still open, R-01 new, the consequential C-14 on GSPR rows 4/11/20.1, zero silent
reopenings); E2E covers the full v1 → v2 flow.

**You test:**
1. Upload the four v2 files into the existing dossier. They attach as new
   versions of ND-TD-000, ND-LB-201, ND-SSP-801 and ND-QA-901, not as new documents.
2. Freeze S2 and open the diff: closures, the two still open, R-01 (CT LoD 100 vs
   10 IFU/mL), and the GSPR still citing IFU rev D.
3. Walk the demo script (implementation plan §8, steps 1–6 and 8) start to finish.
4. Export XLSX and PDF. Would you send these to an NB?
5. Attest the snapshot as reviewed. Check the audit export.

**Your decision at CP3:** Ready for design-partner demos? Does the thin fix loop
(CP4) go into R1 (implementation plan, decision 5)?

### CP4 — Tracked-change fixes (P9)

| Commit | Scope |
|---|---|
| **P9** Patches | Choose a reference passage on an accepted inconsistency → patched copy of the customer's original DOCX with `w:ins`/`w:del` on the target span only, Art. 50(2) marking on AI-drafted text; a reference that adds a claim opens a needs-expert evidence finding instead; scripted patch tests (span-only diff, valid OOXML, verbatim citation) |

Kept separate because IFU/label patches count as high process risk (FDA CSA),
and because it depends on the CP3 decision.

**Automated gate:** scripted patch tests at 100%; patch MD-011 → re-upload →
verified, end to end.

**You test:**
1. Accept MD-011, choose the reference (the RMF/SSP "not validated"), download
   the patched IFU.
2. Open it in Word: one tracked change at the right place, formatting
   untouched, AI-drafted marking visible.
3. Re-upload it → S3 → MD-011 verified, and nothing else changed.

**Your decision at CP4:** Patch quality acceptable for labelling documents? What's
next from the Later list?

### Later (R2/R3, out of scope for this plan's execution)

R2 checks (C-08..C-10, C-12, C-16, C-17) are built (P6b). Still later: NB/FDA
finding object and response pack, N/A justification drafting, format
repackaging (kind `format`), read-only SharePoint/Drive connectors, validation
pack, lifecycle calendar, multi-client workspace, NB-sampling view, family UI,
section-by-section extraction (C-12 drift), annotated-PDF fixes, AI fallback for
unclassified files.

#### US market (FDA): not built

Today the scope's **Markets: also US** checkbox (`marketsUs`) is saved but read
by nothing: an EU + US dossier runs exactly the EU checks, and every citation is
IVDR. What exists: the `fda_ai_letter` slot (shown only when a document claims
it) and an `estar` column on every catalogue row (data, unused).

1. **Now:** label the US checkbox "coming soon" (or disable it) so it does not
   imply US coverage.
2. **US slots when ticked:** 510(k) summary / De Novo request, predicate
   comparison (substantial equivalence), US labelling (21 CFR 809.10), and the
   regulatory pathway and product code in the scope.
3. **eSTAR view:** use the catalogue's `estar` mapping to show the eSTAR section
   for each requirement and an eSTAR-ordered completeness view.
4. **Small US catalogue:** 21 CFR 809.10 labelling, plus the consistency checks
   that apply in both markets (trade name, intended use, UDI / GUDID, label vs
   IFU). A finding cites both the IVDR and the CFR requirement where both exist.
5. **FDA finding object:** import an AI request letter and track each deficiency
   as a finding (shared with the NB response pack).

Needs a US regulatory review of the catalogue, as Catalogue v1 does for the IVDR.

#### MDR (Regulation (EU) 2017/745): not built

Only the IVDR is implemented. Catalogue rows carry an `mdrEquivalent` column
(237 of 238 filled, unused) and the source workbook a 30-row `MDR_vs_IVDR` sheet
("never join MDR and IVDR rows by section number"). MDR needs its own catalogue
(Annexes I–III), MDR classes (I / Is / Im / Ir, IIa, IIb, III) and rules in the
scope, its own slots (CER and PMCF instead of PER and PMPF), and new versions of
the IVD-specific checks (C-06 specimens, C-10, C-11, C-12). The identity and
cross-reference checks (C-01..C-05, C-13, C-14, C-15, LBL) carry over.

## 7. Testing

- Vitest next to source for every check, normaliser, fingerprint and diff
  function. Answer-key rows and near-miss controls become table-driven tests.
- `pnpm dossier-eval` in CI on any change to `src/lib/dossier/**`: `--replay`
  (cached extraction, no LLM) on every PR; live extraction nightly or on demand.
- E2E: `e2e/dossiers.spec.ts` covering create → upload zip → queue → freeze →
  findings → upload v2 → diff, with a stub flag (`ALLOW_TEST_STUB_DOSSIER`,
  test-only, never on Vercel) that serves cached extraction.
- Register new routes in the Turbopack restart note if the first dev compile 404s
  (known dev issue, not a bug).

## 8. Risks

| Risk | Mitigation |
|---|---|
| Real dossiers run to thousands of pages: ingest cost, page budgets, latency | Classification on the first pages + filename + index before full ingest. Dossier-specific page budget. Extraction only on confirmed, slot-relevant documents |
| Holder report leaks into report lists / Insights / counts | Reuse and test the vault-holder filter. Add a test per surface |
| LLM extraction drift silently changes findings | Pinned models, versioned prompts, cache, harness gate before release |
| Fuzzy matching hides character-level ID errors (MD-002) | Exact compare for identifiers. Normalise formats only, never content |
| No real customer dossier yet | Mock + public sets now. Design-partner dossiers under DPA before GA |
| EU hosting not yet enforced | Region pinning in P1 env work. Blocks any real customer upload |
| Patching customer DOCX breaks their formatting | P9 scripted tests. Untouched runs must survive byte-for-byte |

## 9. Open questions

1. **Catalogue review.** Catalogue v1 is a draft that hasn't been
   expert-reviewed (gap-and-risk list in the implementation plan). Checks rest on
   our own reading of the IVDR until an IVD RA expert reviews it (decision 7 in
   the implementation plan).
2. **IVR and EMDN/IVP code lists.** Reg. (EU) 2017/2185 IVR codes and EMDN
   level-3 codes for the scope pick lists. Placeholders until loaded.
3. **Access model.** Owner + admins + explicit grants in R1, or every workspace
   member with the right role?
4. **Holder ownership.** One holder report per dossier (proposed) vs per user.
   Per dossier keeps retrieval scoped and deletion clean.
5. **AI fallback for unclassified files.** P4 shipped rules only (all Module 2
   targets met on the mock dossier). The LLM fallback for files the rules can't
   place is not built yet: before CP2 or after? Decide at CP1.
6. **Answer-key counts for C-16 / C-17 / COMP / LBL.** Truncated in the Drive
   read. Confirmed during P0 when the key is converted to JSON.
7. **Later decisions, not blocking R1:** read-only SharePoint/Drive connectors
   (Module 2 puts them second; the plan has them in R2), legacy .doc/.xls
   conversion, NB-sampling view per IVR / EMDN+IVP group, family UI.
8. **Compliance prerequisites before any real customer dossier:** DPA mirroring
   GDPR Art. 28(3), a published sub-processor list, EU-region LLM endpoints with
   no-retention terms, a no-training clause. RA/legal to confirm the Part 11
   position (analysis copies, no e-signatures in v1).
