import type { JSONContent } from "@tiptap/core";
import type { CriterionDefinition } from "@/lib/document-types/types";
import {
  BIO_BEP_HEADERS,
  BIO_CANDIDATE_HEADERS,
  BIO_MATERIALS_HEADERS,
  type BioContactSection,
} from "./sections";

type Check = NonNullable<CriterionDefinition["check"]>;

function asDoc(value: unknown): JSONContent | null {
  if (!value || typeof value !== "object") return null;
  const doc = value as JSONContent;
  return doc.type === "doc" ? doc : null;
}

function tableRows(doc: JSONContent | null): string[][] {
  if (!doc?.content) return [];
  const table = doc.content.find((n) => n.type === "table");
  if (!table?.content) return [];
  return table.content.map((row) =>
    (row.content ?? []).map((cell) => {
      const texts: string[] = [];
      const walk = (node: JSONContent | undefined) => {
        if (!node) return;
        if (node.type === "text" && typeof node.text === "string") {
          texts.push(node.text);
        }
        for (const child of node.content ?? []) walk(child);
      };
      walk(cell);
      return texts.join(" ").trim();
    })
  );
}

function dataRows(doc: JSONContent | null): string[][] {
  const rows = tableRows(doc);
  return rows.length > 1 ? rows.slice(1) : [];
}

function cellNonEmpty(row: string[], index: number): boolean {
  return Boolean(row[index]?.trim());
}

export const checkContactCategorized: Check = ({ content }) => {
  const c = content as BioContactSection;
  const missing: string[] = [];
  if (!c?.contactNature) missing.push("nature of contact");
  if (!c?.contactDuration) missing.push("duration");
  if (!c?.productClass) missing.push("product contact class");
  if (missing.length) {
    return {
      status: "not_met",
      reasoning: `Contact categorization is incomplete (${missing.join(", ")}).`,
    };
  }
  return {
    status: "met",
    reasoning: "Nature, duration, and product class are selected.",
  };
};

export const checkMaterialsInventoryPresent: Check = ({ content }) => {
  const table = asDoc((content as { table?: unknown })?.table);
  const rows = dataRows(table).filter((row) =>
    row.some((cell) => cell.trim().length > 0)
  );
  if (rows.length === 0) {
    return {
      status: "not_met",
      reasoning: "Material inventory table has no data rows.",
    };
  }
  const materialCol = BIO_MATERIALS_HEADERS.indexOf("Material / grade");
  const flagCol = BIO_MATERIALS_HEADERS.indexOf("Regulatory flag");
  const incomplete = rows.filter(
    (row) => !cellNonEmpty(row, materialCol) || !cellNonEmpty(row, flagCol)
  );
  if (incomplete.length) {
    return {
      status: "partially_met",
      reasoning: `${incomplete.length} row(s) missing material/grade or regulatory flag.`,
    };
  }
  return {
    status: "met",
    reasoning: `${rows.length} material row(s) list grade and regulatory flag.`,
  };
};

export const checkRedMaterialsFlagged: Check = ({ content }) => {
  const table = asDoc((content as { table?: unknown })?.table);
  const rows = dataRows(table);
  const flagCol = BIO_MATERIALS_HEADERS.indexOf("Regulatory flag");
  const notesCol = BIO_MATERIALS_HEADERS.indexOf("Notes / master file");
  const redRows = rows.filter((row) =>
    /red/i.test(row[flagCol] ?? "")
  );
  if (redRows.length === 0) {
    return {
      status: "met",
      reasoning: "No RED-flagged materials in the inventory.",
    };
  }
  const withoutNotes = redRows.filter((row) => !cellNonEmpty(row, notesCol));
  if (withoutNotes.length) {
    return {
      status: "partially_met",
      reasoning: `${withoutNotes.length} RED material(s) lack notes / mitigation (e.g. PFAS alternative plan).`,
    };
  }
  return {
    status: "met",
    reasoning: `${redRows.length} RED material(s) carry notes for regulatory durability.`,
  };
};

export const checkBepEndpointsPresent: Check = ({ content }) => {
  const table = asDoc((content as { table?: unknown })?.table);
  const rows = dataRows(table).filter((row) =>
    row.some((cell) => cell.trim().length > 0)
  );
  if (rows.length < 5) {
    return {
      status: "not_met",
      reasoning: "Biological Evaluation Plan matrix needs the endpoint rows for this contact group.",
    };
  }
  const decisionCol = BIO_BEP_HEADERS.indexOf("Test / waive");
  const rationaleCol = BIO_BEP_HEADERS.indexOf("Rationale");
  const missing = rows.filter(
    (row) => !cellNonEmpty(row, decisionCol) || !cellNonEmpty(row, rationaleCol)
  );
  if (missing.length) {
    return {
      status: "partially_met",
      reasoning: `${missing.length} endpoint row(s) missing test/waive decision or rationale.`,
    };
  }
  return {
    status: "met",
    reasoning: "Endpoint matrix has test/waive decisions with rationales.",
  };
};

export const checkCandidateMatrixPresent: Check = ({ content }) => {
  const table = asDoc((content as { table?: unknown })?.table);
  const rows = dataRows(table).filter((row) =>
    row.some((cell) => cell.trim().length > 0)
  );
  if (rows.length === 0) {
    return {
      status: "not_met",
      reasoning:
        "Candidate comparison matrix is empty — this is the design-selection core.",
    };
  }
  const nameCol = BIO_CANDIDATE_HEADERS.indexOf("Candidate material / design");
  const regCol = BIO_CANDIDATE_HEADERS.indexOf(
    "Regulatory durability (PFAS / CMR-ED)"
  );
  const decisionCol = BIO_CANDIDATE_HEADERS.indexOf("Total / decision");
  const weak = rows.filter(
    (row) =>
      !cellNonEmpty(row, nameCol) ||
      !cellNonEmpty(row, regCol) ||
      !cellNonEmpty(row, decisionCol)
  );
  if (weak.length) {
    return {
      status: "partially_met",
      reasoning: `${weak.length} candidate row(s) missing name, regulatory durability, or decision.`,
    };
  }
  return {
    status: "met",
    reasoning: `${rows.length} candidate(s) scored including regulatory durability.`,
  };
};

export const checkNarrativePresent: Check = ({ content }) => {
  const narrative = asDoc((content as { narrative?: unknown })?.narrative);
  const text = JSON.stringify(narrative ?? {});
  const hasText = /"text"\s*:\s*"[^"]+"/.test(text);
  if (!hasText) {
    return {
      status: "not_met",
      reasoning: "Narrative is empty.",
    };
  }
  return { status: "met", reasoning: "Narrative content is present." };
};
