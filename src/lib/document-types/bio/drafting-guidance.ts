export const BIO_DRAFTING_GUIDANCE = `Draft a design-selection biocompatibility and toxicology assessment for a medical device family.

Standards posture (December 2026):
- Structure the Biological Evaluation Plan to ISO 10993-1:2025 (four contact groups; systemic toxicity duration-scaled).
- For US filings, keep a mapping to FDA Attachment A; the 2018 edition remains acceptable through July 1, 2029. FDA recognized 2025 partially (not clause 6.9).
- For EU MDR, demonstrate GSPRs and state of the art; verify whether EN ISO 10993-1 is on the current harmonised list before claiming presumption of conformity.
- Run CMR/ED (MDR 10.4), REACH SVHC, and PFAS screens at material selection — not at design freeze.

Section priorities:
1. Contact categorization drives the endpoint checklist (blood / patient / non-patient).
2. Material inventory must list grade, supplier, additives, contact group, and RED/AMBER/GREEN regulatory flag.
3. RED materials (PTFE and other PFAS) need an alternative plan even if biocompatibility data are clean.
4. Section Candidate Comparison Matrix is the selection decision — score regulatory durability (PFAS / CMR-ED) alongside biology, extractables, supply, manufacturability, and cost.
5. Do not invent GLP results. Mark gaps and planned tests honestly.

When rewriting tables, keep the seeded header columns unchanged. Prefer concrete device language over generic placeholders.`;
