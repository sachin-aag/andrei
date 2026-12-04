import answerKeyJson from "@/lib/dossier/__fixtures__/mock-dossier/answer-key.json";
import slotLabelsJson from "@/lib/dossier/__fixtures__/mock-dossier/slot-labels.json";
import type { AnswerKey } from "@/lib/dossier/eval/answer-key-types";
import type { SlotLabels } from "@/lib/dossier/eval/score-onboarding";
import { dossierScopeSchema, type DossierScope } from "@/lib/dossier/scope";

/** Gold data for the synthetic NeckarAmp CT/NG mock dossier. */
export const MOCK_DOSSIER_ANSWER_KEY = answerKeyJson as AnswerKey;
export const MOCK_DOSSIER_SLOT_LABELS = slotLabelsJson as SlotLabels;

/** Repo-relative folder holding the v1/ and v2/ DOCX files. */
export const MOCK_DOSSIER_DIR = "src/lib/dossier/__fixtures__/mock-dossier";

/**
 * The scope a reviewer would confirm for the mock dossier: the answer key's
 * "Truth values" tab, entered as reference values for the checks.
 */
export const MOCK_DOSSIER_SCOPE: DossierScope = dossierScopeSchema.parse({
  manufacturerName: "Neckar Diagnostics GmbH",
  srn: "XX-MF-000000001-TEST",
  tradeName: "NeckarAmp CT/NG Real-Time PCR Kit",
  basicUdiDis: ["TEST-BUDI-NDX-CTNG-01"],
  variants: [
    { catalogueNumber: "NDX-CTNG-96", name: "96 reactions", udiDi: "TEST-UDIDI-0000000000096" },
    { catalogueNumber: "NDX-CTNG-48", name: "48 reactions", udiDi: "TEST-UDIDI-0000000000048" },
  ],
  deviceClass: "C",
  classificationRule: "Annex VIII, Rule 3(a)",
  conformityRoute: "Annex IX, Chapters I and III",
  nbName: "Example Certification Body (fictional)",
  nbNumber: "9999",
  certificateNumbers: ["TEST-CERT-2026-0042"],
  marketsEu: true,
});
