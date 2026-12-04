import type { ComponentType } from "react";
import { GenericDocumentEditor } from "./generic-document-editor";
import { GENERIC_TEMPLATE_SECTION_EDITORS } from "./generic-template-section-editor";

export const GENERIC_SECTION_EDITORS: Record<string, ComponentType> = {
  body: GenericDocumentEditor,
  ...GENERIC_TEMPLATE_SECTION_EDITORS,
};
