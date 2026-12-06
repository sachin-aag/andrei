# Dossier Gap Checker — plan 2: US (FDA), MDR, and what is left

Status: draft, 2026-12-06. Follows [plan 1](dossier-gap-checker-plan.md), whose
checkpoints CP1–CP4 and all 17 Module 6 checks are built.

Plan 1 built an IVDR-only checker: one catalogue (`ivdr-catalogue-v1.json`,
238 rows), IVDR classes A–D, IVD document slots and checks. This plan adds two
frameworks on the same engine:

- **US (FDA)** for the devices already covered (IVDs), then medical devices.
  Today the scope's **Markets: also US** box (`marketsUs`) is saved but read by
  nothing: an EU + US dossier runs exactly the EU checks and every citation is
  IVDR.
- **MDR** (Regulation (EU) 2017/745) for medical devices.

Everything else that is not built moves to [Later](#9-later) here, so plan 1
stays a record of what was built.

Regulatory statements below are our own reading, to be reviewed by an RA expert
before a customer relies on them, as Catalogue v1 was for the IVDR (plan 1,
open question 1).

## 1. Principles (unchanged from plan 1)

- Rules decide pass/fail wherever the answer is a match; the model only reads.
- Verbatim citations; reproducible runs (temperature 0, cache, recorded eval).
- People decide: needs-expert findings and accepted risks carry a named reviewer;
  the reviewer chooses which side of a finding is right.
- **New: one dossier, several frameworks.** A finding cites the requirement in
  every framework it applies to (an EU + US label finding cites IVDR Annex I 20
  *and* 21 CFR 809.10). Frameworks never share rows by section number (the
  workbook's `MDR_vs_IVDR` warning).

## 2. Architecture: frameworks

| Piece | Today | Change |
|---|---|---|
| Scope | `deviceClass` ∈ IVDR A–D; `marketsEu` / `marketsUs` booleans | `regulation`: `ivdr` \| `mdr` (EU); `marketsUs` turns on the US layer. Class fields per framework: EU class (IVDR A–D or MDR I / Is / Im / Ir / IIa / IIb / III), US class (I / II / III), US pathway and product code |
| Catalogue | One file, `IVDR_CATALOGUE`, row IDs like `G-20.4.1(c)` | A catalogue per framework (`ivdr-v1`, `mdr-v1`, `us-v1`), each row tagged with its framework. Row IDs get a framework prefix where they would collide (`MDR:G-23.4`, `US:809.10(b)(5)`). `resolveCatalogueRef` and the Requirement links on a finding work across catalogues |
| Applicability | Free-text applicability evaluated against class + flags | Same evaluator, per framework; new tags (implantable, sterile, measuring, reusable surgical, software, drug-device, Annex XVI; US: Rx / OTC, 510(k) / De Novo / PMA) |
| Slots | 28 IVD slots | Slot sets per framework: shared slots (DoC, labels, IFU, risk file, PMS plan …) plus framework slots (CER, PMCF, SSCP, implant card; 510(k) summary, predicate comparison, Form 3881, eSTAR) |
| Checks | `DOSSIER_CHECKS` with release 1 / 2 | Each check declares the frameworks it runs for and its requirement refs per framework. Identity and cross-reference checks run once and cite all active frameworks |
| Snapshot | Stamps `CATALOGUE_VERSION` | Stamps the version of every active catalogue |
| Report / exports | IVDR wording | Framework badge on each requirement; XLSX/PDF group requirements by framework; eSTAR-ordered view for US |

**No migration needed for families or frameworks in the documents table**:
`dossier_documents.deviceScope` already exists. The scope is jsonb, so new scope
fields need no migration either; snapshots keep the frozen scope.

## 3. US (FDA)

### 3.1 Scope (US layer)

| Field | Why | Cross-check |
|---|---|---|
| US device class (I / II / III) | Pathway and controls | Classification regulation |
| Pathway: 510(k) / De Novo / PMA / exempt | Which submission contents apply | Cover letter, eSTAR |
| Product code + regulation number (21 CFR 862–892) | Classification | 510(k) summary, eSTAR |
| Predicate device(s): 510(k) number (K######), name, manufacturer | Substantial equivalence | SE comparison, 510(k) summary |
| Indications for use (as on Form FDA 3881) | US intended use, may differ from the EU intended purpose | IFU, labelling, 510(k) summary |
| Rx only / OTC | Labelling rules (21 CFR 801.109) | Label, IFU |
| GUDID device identifiers | UDI (21 CFR 801 Subpart B, Part 830) | Label UDI-DI (C-02) |

### 3.2 US slots (on when `marketsUs`)

510(k) summary or statement (21 CFR 807.92 / 807.93) · Indications for Use form
(FDA 3881) · Substantial-equivalence comparison · Cover letter / eSTAR ·
US labelling (IFU and labels to 21 CFR 809.10 for IVDs, 21 CFR 801 for devices)
· Truthful and accurate statement (807.87(k)) · Performance testing summaries ·
Software documentation (FDA's premarket software guidance) and cybersecurity
(section 524B) when the software flag is set · FDA AI request letter /
response (exists today, never reported missing).

### 3.3 US catalogue v1 (`us-v1`)

Authored like Catalogue v1, in a sheet imported by a script:

- 21 CFR 809.10 labelling elements for IVDs (intended use, Rx statement,
  reagent and storage information, specimen collection, procedure, results,
  limitations, expected values, performance characteristics …)
- 21 CFR 801 labelling for devices (for the MDR phase)
- 21 CFR 807.87 / 807.92 premarket notification contents
- eSTAR sections: every row carries its eSTAR section; the IVDR catalogue's
  existing `estar` column maps the EU rows onto the same sections
- UDI / GUDID requirements

### 3.4 US checks

| ID | Check | Documents compared | Method |
|---|---|---|---|
| US-01 | Indications for use identical on Form 3881, 510(k) summary and US labelling; differences from the EU intended purpose shown as "differs between markets: confirm intended" (low) | 3881, 510(k) summary, IFU, EU intended purpose | llm extract → element-wise rule (reuses C-05 extraction) |
| US-02 | Predicate identical everywhere (K-number, name, manufacturer, product code) | 510(k) summary, SE comparison, cover letter | rule |
| US-03 | Product code, regulation number and US class consistent | Scope, 510(k) summary, eSTAR | rule |
| US-04 | 809.10 labelling elements present in the US IFU | US IFU | llm checklist (like the PMPF element checklist) |
| US-05 | GUDID DIs = label UDI-DIs = variant table | Labels, UDI list | rule (extends C-02) |
| US-06 | Performance claims in the 510(k) summary = study reports = labelling | 510(k) summary, APR / CPR, IFU | reuses C-11 / C-12 extraction |
| US-07 | Rx only / OTC statement matches the scope | Label, IFU | rule |
| US-08 | Every required eSTAR section has a document | All slots | rule (completeness, eSTAR order) |
| US-09 | Software level of documentation and cybersecurity documents present for software / cyber devices | Software docs | presence + llm |

Shared checks (C-01 … C-05, C-07, C-14, LBL, COMP) cite the CFR requirement too
when the US layer is on.

### 3.5 eSTAR view

Completeness and findings ordered by eSTAR section, alongside the Annex II /
IMDRF views (plan 1's "own canonical model, with Annex II, IMDRF and eSTAR as
views over it"). XLSX export gets an eSTAR column.

## 4. MDR (Regulation (EU) 2017/745)

### 4.1 Scope

`regulation: "mdr"`. MDR class (I, Is, Im, Ir, IIa, IIb, III) and Annex VIII
rule (22 rules); EMDN code; flags: implantable, sterile, measuring function,
reusable surgical instrument, active, software (Rule 11), drug-device
combination (Art. 1(8)–(9), Annex I 12.1), Annex XVI (no medical purpose),
animal / human tissue; conformity route (Annex IX, X, XI); legacy status under
Art. 120 as amended by Reg. (EU) 2023/607 (31 Dec 2027 for class III and IIb
implantables bar exceptions, 31 Dec 2028 for the rest).

### 4.2 MDR catalogue v1 (`mdr-v1`)

Source: the catalogue workbook's `mdrEquivalent` column (filled for 237 of 238
IVDR rows), the 30-row `MDR_vs_IVDR` sheet, and EUR-Lex. It is a new
catalogue, not a relabelled IVDR one: Annex I GSPR numbering differs (MDR
Chapter III is section 23, IVDR's is 20), Annex II / III differ in substance,
and clinical evaluation (Art. 61, Annex XIV) replaces performance evaluation.
Needs RA review before it is relied on.

### 4.3 MDR slots

Shared: DoC (Annex IV), device description and specification, GSPR checklist,
labels, IFU, risk management file, PMS plan, verification and validation,
classification rationale, NB certificate. MDR-specific: clinical evaluation
plan and report (CEP / CER), PMCF plan and evaluation report (or justified
N/A), SSCP (Art. 32, class III and implantables), implant card and patient
information (Art. 18, implantables), biological evaluation (ISO 10993-1),
sterilisation validation, software documentation (IEC 62304), shelf-life /
ageing, usability, PMS report (class I) / PSUR (IIa, IIb, III).

### 4.4 MDR checks

**Carry over** (MDR requirement refs, same code): C-01 Basic UDI-DI, C-02 UDI-DI
list, C-03 names, C-04 class and rule (MDR rules), C-05 intended purpose, C-07
intended user, C-08 population, C-09 residual risks → IFU warnings (Annex I
23.4), C-13 GSPR pointers and N/A reasons (MDR numbering), C-14 revisions, C-15
DoC vs NB and certificate, C-16 PMS → PSUR → CER → SSCP chain, LBL, COMP, SLOT.

**IVD-only, not run for MDR:** C-06 specimens, C-10 interfering substances,
C-11 analytical performance, C-12 clinical performance (IVD), C-17
metrological traceability.

**New MDR checks:**

| ID | Check | Documents compared | Method |
|---|---|---|---|
| M-01 | Clinical benefits, performance and side-effects claimed in IFU / SSCP / labelling are in the CER | IFU, SSCP, CER | llm extract → rule |
| M-02 | CER covers every indication, variant and user group in scope; an equivalence claim names the device and (class III / implantable) the data-access contract (Art. 61(5)) | CER, device description, scope | llm, needs expert |
| M-03 | PMCF plan / report present, or N/A justified; PMCF findings feed the CER | PMCF, CER | presence + llm |
| M-04 | SSCP present for class III / implantables and consistent with CER and IFU | SSCP, CER, IFU | rule + llm |
| M-05 | Materials in the device description = materials in the biological evaluation; contact type and duration agree; CMR / endocrine-disrupting substances > 0.1 % w/w justified and labelled (Annex I 10.4) | Device description, biological evaluation, label | llm extract → rule |
| M-06 | Sterile claim and method on label / IFU = sterilisation validation; sterility consistent with class Is | Label, IFU, sterilisation report | rule |
| M-07 | Shelf life on the label = ageing study; device lifetime in IFU = risk file / CER | Label, IFU, ageing study, risk file | rule |
| M-08 | Software version on label / IFU = software documentation; Rule 11 class consistent with intended purpose | Label, IFU, software docs, classification | rule + llm |
| M-09 | Implant card and patient information present for implantables and consistent with the IFU (Art. 18) | Implant card, IFU | presence + rule |
| M-10 | Measuring-function accuracy claims (class Im) = metrology evidence (Annex I 15) | IFU, verification report | llm extract → rule |

The ISO 10993 drafting document type on the biocompatibility branch (standalone,
27 commits behind main) is a natural source for M-05's biological evaluation;
linking them is in Later.

## 5. Test data (dependency)

| Need | Status |
|---|---|
| US layer on the IVD mock dossier: a synthetic 510(k) set (summary, 3881, SE comparison, US IFU) with planted issues and an answer key | **Not made.** Who authors it: you, or I draft it for your review? |
| A synthetic MDR mock dossier (class IIb or III, implantable or sterile, so M-04 … M-09 apply) with an answer key and near-miss controls | **Not made.** Same question |
| Public MDR / FDA documents for parsing robustness (public 510(k) summaries, published SSCPs) | Can be listed from public sources |

The IVD mock dossier's 40/40 is a tuning-set score; both new sets need held-out
issues too.

## 6. Delivery: checkpoints

Same rhythm as plan 1: one commit per phase with unit tests and `pnpm precommit`
green; I stop only at checkpoints with the gate run and a manual test script.

| Checkpoint | Phases | What you can do at the end | Your decision |
|---|---|---|---|
| **CP-A — Frameworks, no behaviour change** | P0 US box labelled "coming soon" (ships at once). P1 catalogue per framework, framework-tagged refs, checks declare frameworks, snapshot stamps every catalogue. P2 scope `regulation` + class per framework (MDR / US fields hidden until their CP) | The IVD mock dossier still scores 40/40 and 42/42; requirement links show an IVDR badge | US or MDR next? |
| **CP-B — US for IVDs** | P3 US scope fields + slots. P4 `us-v1` import. P5 US-01 … US-09 and dual citations on shared checks. P6 eSTAR view + export | Tick US on the mock dossier, upload the 510(k) set, see US slots, US findings and CFR citations next to IVDR ones | Wording; is the "differs between markets" finding useful or noise? |
| **CP-C — MDR onboarding** | P7 `mdr-v1` import. P8 MDR scope, classes and rules, slots, classification rules. P9 carry-over checks with MDR refs | Create an MDR dossier, upload the MDR mock, see it sorted into MDR slots; identity / revision / GSPR findings cite MDR | Slot taxonomy for MDR right? |
| **CP-D — MDR checks** | P10 M-01 … M-05 (clinical, materials). P11 M-06 … M-10 (sterility, shelf life, software, implant card, measuring). P12 eval on the MDR answer key | Full MDR report on the MDR mock; recorded eval | Ready for an MDR design partner? |
| **CP-E — US for medical devices** (optional) | P13 21 CFR 801 rows and device applicability in `us-v1`; US checks for MDR-type devices | An MDR + US dossier | — |

Recommendation: CP-A, then CP-B (smallest step: same devices, same mock
dossier), then CP-C / CP-D. CP-C and CP-D wait on the MDR mock dossier.

## 7. Risks

| Risk | Mitigation |
|---|---|
| Catalogue rows written without RA review | Mark `us-v1` / `mdr-v1` as draft in the report (as Catalogue v1 is); RA review before a design partner relies on them |
| Joining frameworks by section number gives wrong citations | Separate catalogues; cross-framework links only through explicit mapping rows |
| Rules tuned on one synthetic dossier per framework | Held-out issues in each mock; a real dossier before GA |
| Scope gets long for EU + US | Show US and MDR fields only when chosen; pre-fill from documents as today |
| US and EU intended use legitimately differ | US-01 reports differences between markets as low and "confirm intended", not as an error |

## 8. Open questions for this plan

1. Order: US first (recommended) or MDR first?
2. Who authors the US and MDR mock dossiers and answer keys?
3. US scope: IVDs only at first (CP-B), devices later (CP-E)?
4. Do US findings need FDA guidance links (e.g. software, biocompatibility
   guidance) as well as CFR sections?

## 9. Later

Everything not built from plan 1, with the release it was given where it had
one. Descriptions in italics are our reading where plan 1 only named the item.

### Before any real customer dossier (blocking)

- **EU-region AI endpoints** with no retention (checks call Gemini on Vertex
  `global` today; decision D5).
- **Compliance prerequisites:** a GDPR data processing agreement mirroring
  Art. 28(3); a published sub-processor list; a no-training clause; the Part 11
  position confirmed by RA / legal (analysis copies, no e-signatures in v1).
- **Catalogue v1 expert review** by an IVD RA expert.
- **A held-out design-partner dossier**: the mock dossier's 40/40 is an upper
  bound (the rules were written against it).

### Release candidates

| Item | Release | What it does |
|---|---|---|
| Read-only SharePoint and Drive connectors | R2 (plan 1, open question 7) | Pull dossier files from the customer's SharePoint or Drive instead of uploading a zip |
| Family UI (device families) | R3 ("families need no migration") | One dossier covering several devices by Basic UDI-DI, using the existing `deviceScope` field |

### Unassigned

| Item | What it does |
|---|---|
| NB / FDA finding object and response pack | *Import an NB deficiency list or FDA AI letter, track each question as a finding, assemble the response* (shared with US slots) |
| N/A justification drafting | *Draft the reason a GSPR or catalogue row does not apply* |
| Format repackaging | *Rearrange the dossier into the structure an NB or submission expects*; would give the unused `format` finding kind its checks |
| Validation pack | *Evidence the tool itself is validated, for the customer's QMS* |
| Lifecycle calendar | *Due dates for PSUR, PER / CER updates, certificate renewals* |
| Multi-client workspace | *One account running dossiers for several clients (consultancies)* |
| NB sampling view | *Which devices an NB would sample per IVR or EMDN + IVP group* |
| Legacy .doc / .xls conversion | Read old binary Office files |
| Biocompatibility link | Feed the ISO 10993 document type (biocompatibility branch) into the MDR biological-evaluation slot and M-05 |

### Quality gaps in what is built

- **Section-by-section extraction.** Whole-document extraction drifts when a
  changed document is re-read (C-12 after the MD-011 fix). Extract per section,
  cached by section text.
- **AI fallback for unclassified files.** Classification is rules only; files
  they cannot place go to the queue.
- **PDF fixes.** Fixes are drafted for Word only. Options: ask for the Word
  source, or an annotated PDF (highlight + note, no edit of the controlled PDF).
- **A flipped inconsistency fixes only the cited documents.** Checks cite one or
  two references; uncited documents holding the old value surface on the next
  run. Fixing every holder needs the checks to cite all of them.
- **Flipped AI-drafted fixes need a live model**: the recording covers the
  check's own direction only.

### Open decisions carried from plan 1

- Does CP4 (tracked-change fixes) count toward R1? (Releases are check groups
  today; `main` carries no release tag and `package.json` is 0.1.3.)
- Access model: owner + admins + explicit grants, or every workspace member with
  the right role?
- One holder report per dossier (proposed) or per user?
- IVR (Reg. (EU) 2017/2185) and EMDN level-3 / IVP code lists for the scope pick
  lists (placeholders today).
