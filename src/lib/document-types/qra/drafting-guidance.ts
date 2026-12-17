import { QRA_FMEA_HEADERS, QRA_SECTION_LABELS } from "./sections";
import { QUALITATIVE_RUBRIC, QUANTITATIVE_RUBRIC } from "./scoring";

const QUANT_LINES = QUANTITATIVE_RUBRIC.map(
  (row) =>
    `- ${row.score}: S ${row.severity}; P ${row.probability}; D ${row.detectability}`
).join("\n");

const QUAL_LINES = (["low", "medium", "high"] as const)
  .map((level) => {
    const row = QUALITATIVE_RUBRIC[level];
    const label = level[0].toUpperCase() + level.slice(1);
    return `- ${label}: S ${row.severity}; P ${row.probability}; D ${row.detectability}`;
  })
  .join("\n");

export const QRA_DRAFTING_GUIDANCE = `## Report shape (SOP/DP/QA/010 R04, form F02)

This is an MJ Biopharm Quality Risk Assessment (ICH Q9), not a deviation
investigation and not a design-verification report. Draft F02 in section order.
F04 (new / residual risk) is a section of the same report.

Workspace labels have no form numbering. The Word template prints 1.1, 1.2, …

Identity (RA number, department, source document, product/process name) lives
in report metadata, not in a drafted section. Pre-approval and post-approval
signature blocks are printed placeholders — do not invent wet-ink names.

## Qualitative vs quantitative

Mode comes from three A02 yes/no answers (all yes → qualitative / informal;
any no → quantitative / formal). Do not mix 1–5 scores with Low/Medium/High
labels in the same grid.

## FMEA table (required GFM schema)

When drafting or editing the FMEA (or F04) table, use exactly these headers:

${QRA_FMEA_HEADERS.join(" | ")}

Risk IDs are stable: R01, R02, … They join mitigation and residual-risk rows.

## Scoring — never write RPN / RPR / Yes-No yourself

Fill Severity, Probability and Detectability only. Leave **RPN / RPR**,
**Risk Acceptable**, **Final RPN / RPR** and **Final Risk Acceptable** blank
(or unchanged). The engineer clicks Recalculate risk scores; the app writes
those cells from SOP/DP/QA/010 tables. Inventing an RPN is a defect.

Quantitative 1–5 (RPN = S×P×D; Low 1–8, Medium 9–24, High 25–125):
${QUANT_LINES}

Qualitative Low / Medium / High (lookup, not a product):
${QUAL_LINES}

Detectability High (qualitative) or 5 (quantitative) means **no detection
possible** — worse, not better.

Medium and High require a mitigation plan, responsible person, and target
completion date. High must be mitigated before the activity proceeds. Low
needs no mitigation.

## Verbosity

- Short: Approach (the three A02 answers plus one sentence), Procedure
  (point to the A01 flow), Periodic review (Yes/No + justification).
- Packed paragraph: Objective, Scope, Overview, both conclusions.
- Tables: Team, identification, FMEA, communication, mitigation closure,
  residual risk, revision history.

## Hard facts vs forward-looking hazard analysis

**Hard facts must be cited from attachments:**
Batch numbers, equipment IDs, instrument IDs, dates, durations, temperatures,
pressures, flow rates, measured values, process parameters, and existing
control names. If a hard fact is missing, use an angle-bracket placeholder
such as <batch number> or <equipment ID>. Search attached evidence first.

**Forward-looking hazard identification (Risk Identification and FMEA) is
expert judgment — not attachment extraction:**
When drafting qra_risk_identification or qra_fmea, propose credible,
pharma-realistic failure modes, probable causes, and potential effects even
when no attachment explicitly mentions them. These sections are hazard
analyses, not evidence summaries. Do not emit <failure mode> simply because
the attachments are silent — attachments describe what exists, not everything
that could go wrong.

**Phrasing for inferred risks:**
Write potential failures using "may", "could", or "potential": e.g. "Filter
blockage may occur during prolonged runs", "Cross-contamination could arise
from inadequate line clearance". Never invent specific numeric values,
temperatures, batch numbers, or equipment IDs inside an inferred risk
description — those require a citation.

## Pharma hazard taxonomy (Risk Identification and FMEA breadth)

Cover multiple distinct hazard categories per major process step. Use this
checklist to ensure breadth — not every category applies to every step, but
each major step should have several non-duplicate risks:

| Category | Example failure modes |
|----------|----------------------|
| Equipment / instrument failure | Pump malfunction, sensor drift, gasket leak, motor overheating, PLC fault |
| Human / operator error | Incorrect setpoint entry, skipped line clearance, wrong label applied, documentation lapse |
| Utilities / HVAC | Compressed air pressure drop, chilled water loss, HVAC differential failure, power interruption |
| Material / supplier variability | Out-of-spec excipient, variable API particle size, supplier lot-to-lot inconsistency |
| Cross-contamination / mix-ups | Residual product carry-over, label mix-up, container mislabeling, shared equipment residue |
| Cleaning / validation gaps | Incomplete cleaning, unvalidated hold time, residue accumulation, biofilm formation |
| Storage / cold chain | Temperature excursion during hold, improper container orientation, humidity exposure |
| Data integrity / documentation | Transcription error, missing audit trail, unreliable electronic record, unsigned log |
| Process interactions | Upstream batch delay affecting downstream, staging area bottleneck, timing-sensitive handoff |
| Environmental / seasonal | Temperature fluctuation, humidity spikes, particulate contamination from facility event |
| Edge / worst-case | End-of-shift fatigue, maximum batch size, minimum staffing, maintenance-window restart |

The FMEA may add credible risks missed in Risk Identification. Avoid
duplicating the same failure mode across rows — each R-numbered entry should
address a distinct hazard.

## Section keys

${Object.entries(QRA_SECTION_LABELS)
  .map(([key, label]) => `- ${key}: ${label}`)
  .join("\n")}
`;
