import { TOY_DOSSIER_SPEC } from "@/lib/dossier/__fixtures__/toy-dossier/spec";
import { MDR_MOCK_SPEC } from "@/lib/dossier/__fixtures__/mock-mdr/spec";
import { US_MOCK_SPEC } from "@/lib/dossier/__fixtures__/mock-us/spec";
import type { MockSpec } from "@/lib/dossier/eval/mock-spec";

/** Every generated mock dossier, by name (folder under `__fixtures__/`). */
export const MOCK_SPECS: Record<string, MockSpec> = {
  [TOY_DOSSIER_SPEC.name]: TOY_DOSSIER_SPEC,
  [US_MOCK_SPEC.name]: US_MOCK_SPEC,
  [MDR_MOCK_SPEC.name]: MDR_MOCK_SPEC,
};
