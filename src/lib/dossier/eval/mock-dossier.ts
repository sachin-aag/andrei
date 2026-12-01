import answerKeyJson from "@/lib/dossier/__fixtures__/mock-dossier/answer-key.json";
import slotLabelsJson from "@/lib/dossier/__fixtures__/mock-dossier/slot-labels.json";
import type { AnswerKey } from "@/lib/dossier/eval/answer-key-types";
import type { SlotLabels } from "@/lib/dossier/eval/score-onboarding";

/** Gold data for the synthetic NeckarAmp CT/NG mock dossier. */
export const MOCK_DOSSIER_ANSWER_KEY = answerKeyJson as AnswerKey;
export const MOCK_DOSSIER_SLOT_LABELS = slotLabelsJson as SlotLabels;

/** Repo-relative folder holding the v1/ and v2/ DOCX files. */
export const MOCK_DOSSIER_DIR = "src/lib/dossier/__fixtures__/mock-dossier";
