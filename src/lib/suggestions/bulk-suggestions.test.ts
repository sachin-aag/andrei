import { describe, expect, it, vi, beforeEach } from "vitest";
import type { CommentRecord } from "@/types/report";
import type { SectionType } from "@/db/schema";
import { seededTableDoc } from "@/lib/document-types/design-verification/sections";
import { cvpEquipmentSamplingSeed } from "@/lib/document-types/cvp/sections";
import { ELR_RESPONSIBILITIES_HEADERS } from "@/lib/document-types/elr/sections";
import { buildTableOperationPreviewDoc } from "@/lib/suggestions/table-preview";
import { applyTableOperation } from "@/lib/suggestions/table-operation";
import { suggestionInsertMarkName } from "@/lib/tiptap/suggestion-marks";
import {
  acceptAllSuggestions,
  acceptAllSuggestionsInReport,
  dismissAllSuggestions,
  dismissAllSuggestionsInReport,
  formatBulkApplyToast,
  formatBulkDismissToast,
  reportSuggestionQueues,
  shouldShowSuggestionBulkActions,
} from "./bulk-suggestions";

function comment(
  id: string,
  insert: string,
  anchor: string,
  section: SectionType = "define"
): CommentRecord {
  return {
    id,
    reportId: "report-1",
    parentId: null,
    sectionId: "s1",
    section,
    authorId: "ai",
    content: JSON.stringify({
      deleteText: "",
      insertText: insert,
      reasoning: "seed",
    }),
    anchorText: anchor,
    contentPath: "narrative",
    fromPos: null,
    toPos: null,
    status: "open",
    kind: "ai_fix",
    source: "ai",
    externalAuthorName: null,
    externalAuthorInitials: null,
    externalCommentId: null,
    externalCreatedAt: null,
    locked: false,
    evaluationId: null,
    createdAt: "2026-01-01T00:00:00.000Z",
  };
}

const first = comment("c1", " on line FL-02", "a deviation was observed");
const second = comment("c2", " by 12%", "The result exceeded limits");
const stale = comment("c3", " missing", "this text is not in the document");

const sectionContent = {
  narrative: {
    type: "doc",
    content: [
      {
        type: "paragraph",
        content: [
          {
            type: "text",
            text: "On 01/01/2026 a deviation was observed. The result exceeded limits.",
          },
        ],
      },
    ],
  },
};

function tableDoc(headers: string[], rows: string[][]) {
  const cell = (type: "tableHeader" | "tableCell", text: string) => ({
    type,
    attrs: { colspan: 1, rowspan: 1, colwidth: null },
    content: [
      {
        type: "paragraph",
        content: text ? [{ type: "text", text }] : undefined,
      },
    ],
  });
  return {
    type: "doc",
    content: [
      {
        type: "table",
        content: [
          {
            type: "tableRow",
            content: headers.map((h) => cell("tableHeader", h)),
          },
          ...rows.map((row) => ({
            type: "tableRow",
            content: row.map((c) => cell("tableCell", c)),
          })),
        ],
      },
    ],
  };
}

describe("shouldShowSuggestionBulkActions", () => {
  it("hides the bulk row when nothing is open", () => {
    expect(shouldShowSuggestionBulkActions(0)).toBe(false);
  });

  it("shows the bulk row for a single suggestion", () => {
    expect(shouldShowSuggestionBulkActions(1)).toBe(true);
  });

  it("shows the bulk row when a queue exists", () => {
    expect(shouldShowSuggestionBulkActions(2)).toBe(true);
  });
});

describe("formatBulkApplyToast", () => {
  it("reports a full apply", () => {
    expect(formatBulkApplyToast(3, 0)).toBe("Applied 3 suggestions");
  });

  it("reports skipped leftovers as left open", () => {
    expect(formatBulkApplyToast(2, 1)).toBe(
      "Applied 2 suggestions. 1 no longer fits and was left open."
    );
    expect(formatBulkApplyToast(0, 2)).toBe(
      "None of these suggestions could be applied. Dismiss them or run Suggest fixes again."
    );
  });

  it("reports conflicted cards as left open for review", () => {
    expect(formatBulkApplyToast(1, 0, 0, 1)).toBe(
      "Applied 1 suggestion. 1 was left open because its text changed: review it on the card."
    );
    expect(formatBulkApplyToast(0, 0, 0, 2)).toBe(
      "The text 2 suggestions were written for has changed. Review them on the cards."
    );
  });

  it("reports same-table leftovers dismissed as replaced", () => {
    expect(formatBulkApplyToast(1, 0, 1)).toBe(
      "Applied 1 suggestion. 1 replaced by it was dismissed."
    );
    expect(formatBulkApplyToast(2, 1, 2)).toBe(
      "Applied 2 suggestions. 2 replaced by them were dismissed. 1 no longer fits and was left open."
    );
  });
});

describe("formatBulkDismissToast", () => {
  it("reports a full dismiss", () => {
    expect(formatBulkDismissToast(2, 0)).toBe("Dismissed 2 suggestions");
  });
});

describe("acceptAllSuggestions", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it("applies each locatable suggestion and skips stale ones", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({ ok: true, json: async () => ({}) }) as Response)
    );

    const result = await acceptAllSuggestions({
      reportId: "report-1",
      section: "define",
      comments: [first, stale, second],
      sectionContent: structuredClone(sectionContent),
    });

    expect(result.appliedIds).toEqual(["c1", "c2"]);
    expect(result.skippedIds).toEqual(["c3"]);
    expect(result.failedIds).toEqual([]);
    const text = JSON.stringify(result.nextSection);
    expect(text).toContain("on line FL-02");
    expect(text).toContain("by 12%");
  });

  it("leaves unlocatable leftovers open instead of dismissing them", async () => {
    const urls: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        urls.push(String(url));
        return { ok: true, json: async () => ({}) } as Response;
      })
    );

    const result = await acceptAllSuggestions({
      reportId: "report-1",
      section: "define",
      comments: [stale, first],
      sectionContent: structuredClone(sectionContent),
    });

    expect(result.appliedIds).toEqual(["c1"]);
    expect(result.skippedIds).toEqual(["c3"]);
    expect(urls.some((url) => url.includes("/comments/c3"))).toBe(false);
  });

  it("does not write status when a queue is entirely unlocatable", async () => {
    const urls: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        urls.push(String(url));
        return { ok: true, json: async () => ({}) } as Response;
      })
    );

    const result = await acceptAllSuggestions({
      reportId: "report-1",
      section: "define",
      comments: [stale],
      sectionContent: structuredClone(sectionContent),
    });

    expect(result.appliedIds).toEqual([]);
    expect(result.skippedIds).toEqual(["c3"]);
    expect(urls.filter((url) => url.includes("/sections/"))).toHaveLength(0);
    expect(urls.some((url) => url.includes("/comments/c3"))).toBe(false);
  });

  it("PATCHes the section once for non-overlapping suggestions", async () => {
    const urls: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        urls.push(String(url));
        return { ok: true, json: async () => ({}) } as Response;
      })
    );

    await acceptAllSuggestions({
      reportId: "report-1",
      section: "define",
      comments: [first, second],
      sectionContent: structuredClone(sectionContent),
    });

    expect(urls.filter((url) => url.includes("/sections/define"))).toHaveLength(1);
    expect(urls.filter((url) => url.includes("/comments/"))).toHaveLength(2);
  });

  it("retries a leftover that only locates after an earlier apply", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({ ok: true, json: async () => ({}) }) as Response)
    );

    const follow = comment("c-follow", " during CIP", "on line FL-02");
    follow.content = JSON.stringify({
      deleteText: "",
      insertText: " during CIP",
      reasoning: "depends-on-c1",
    });

    const result = await acceptAllSuggestions({
      reportId: "report-1",
      section: "define",
      comments: [first, follow],
      sectionContent: structuredClone(sectionContent),
    });

    expect(result.appliedIds).toEqual(["c1", "c-follow"]);
    expect(result.skippedIds).toEqual([]);
    const landed = JSON.stringify(result.nextSection);
    expect(landed).toContain("on line FL-02");
    expect(landed).toContain("during CIP");
  });

  it("lands an insert-only leftover whose citation second cannot locate", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({ ok: true, json: async () => ({}) }) as Response)
    );

    const para = (text: string) => ({
      type: "paragraph",
      content: [{ type: "text", text }],
    });
    const tra =
      "A TRA was performed in accordance with ISO 10993-17 [1].";
    const base = {
      type: "doc",
      content: [
        para(tra),
        para("Citations:"),
        {
          type: "orderedList",
          content: [
            {
              type: "listItem",
              content: [para("1. [TMA-06.xlsx, p. 1]")],
            },
          ],
        },
      ],
    };
    const intent = {
      type: "doc",
      content: [
        para(`${tra} The assessment addresses the cohort of concern [1].`),
        para("Citations:"),
        {
          type: "orderedList",
          content: [
            {
              type: "listItem",
              content: [para("1. [TMA-06.xlsx, p. 1]")],
            },
            {
              type: "listItem",
              content: [para("2. [TMA-10.pdf, p. 1]")],
            },
          ],
        },
      ],
    };
    const leftover = comment(
      "tox-1",
      "The assessment addresses the cohort of concern [1].",
      tra
    );
    leftover.content = JSON.stringify({
      deleteText: "",
      insertText: "The assessment addresses the cohort of concern [1].",
      reasoning: "cohort",
      second: {
        anchorText: "this citation anchor is not in the document",
        deleteText: "",
        insertText: "Citations:\n1. [TMA-10.pdf, p. 1]",
      },
      suggestionBase: base,
      suggestionIntent: intent,
    });

    const result = await acceptAllSuggestions({
      reportId: "report-1",
      section: "define",
      comments: [leftover],
      sectionContent: { narrative: structuredClone(base) },
    });

    expect(result.appliedIds).toEqual(["tox-1"]);
    expect(result.skippedIds).toEqual([]);
    expect(JSON.stringify(result.nextSection)).toContain("cohort of concern");
  });

  it("lands a locatable body insert when merge is absent and the citation second cannot locate", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({ ok: true, json: async () => ({}) }) as Response)
    );

    const tra =
      "A TRA was performed in accordance with ISO 10993-17 [1].";
    const leftover = comment(
      "tox-legacy",
      "The assessment addresses the cohort of concern [1].",
      tra
    );
    leftover.content = JSON.stringify({
      deleteText: "",
      insertText: "The assessment addresses the cohort of concern [1].",
      reasoning: "cohort",
      second: {
        anchorText: "this citation anchor is not in the document",
        deleteText: "",
        insertText: "Citations:\n1. [TMA-10.pdf, p. 1]",
      },
    });

    const result = await acceptAllSuggestions({
      reportId: "report-1",
      section: "define",
      comments: [leftover],
      sectionContent: {
        narrative: {
          type: "doc",
          content: [
            {
              type: "paragraph",
              content: [{ type: "text", text: tra }],
            },
          ],
        },
      },
    });

    expect(result.appliedIds).toEqual(["tox-legacy"]);
    expect(result.skippedIds).toEqual([]);
    expect(JSON.stringify(result.nextSection)).toContain("cohort of concern");
  });

  it("lands an insert-only leftover after a same-field heading insert in the same batch", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({ ok: true, json: async () => ({}) }) as Response)
    );

    const para = (text: string) => ({
      type: "paragraph",
      content: [{ type: "text", text }],
    });
    const positioned =
      "Once positioned across the target vascular site, the catheter connects to an infusion pump.";
    const base = { type: "doc", content: [para(positioned)] };
    const leftover = comment(
      "s1",
      "The device is sterilized via <Sterilization method> for single use only.",
      positioned
    );
    leftover.content = JSON.stringify({
      deleteText: "",
      insertText:
        "The device is sterilized via <Sterilization method> for single use only.",
      reasoning: "placeholder",
      suggestionBase: base,
      suggestionIntent: {
        type: "doc",
        content: [
          para(
            `${positioned} The device is sterilized via <Sterilization method> for single use only.`
          ),
        ],
      },
    });
    leftover.createdAt = "2026-01-01T00:00:00.000Z";
    const heading = comment(
      "h1",
      "### 2.4 Sterilization\nThe device is sterilized via ethylene oxide (EtO) for single use only.",
      positioned
    );
    heading.content = JSON.stringify({
      deleteText: "",
      insertText:
        "### 2.4 Sterilization\nThe device is sterilized via ethylene oxide (EtO) for single use only.",
      reasoning: "heading",
      suggestionBase: base,
      suggestionIntent: {
        type: "doc",
        content: [
          para(positioned),
          {
            type: "heading",
            attrs: { level: 3 },
            content: [{ type: "text", text: "2.4 Sterilization" }],
          },
          para(
            "The device is sterilized via ethylene oxide (EtO) for single use only."
          ),
        ],
      },
    });
    heading.createdAt = "2026-01-01T00:15:00.000Z";

    const result = await acceptAllSuggestions({
      reportId: "report-1",
      section: "define",
      comments: [leftover, heading],
      sectionContent: { narrative: structuredClone(base) },
    });

    expect(result.appliedIds).toEqual(expect.arrayContaining(["s1", "h1"]));
    expect(result.skippedIds).toEqual([]);
    const landed = JSON.stringify(result.nextSection);
    expect(landed).toContain("ethylene oxide");
    expect(landed).toContain("Sterilization method");
  });

  it("leaves a conflicted leftover open and writes nothing for it, run after run", async () => {
    const urls: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        urls.push(String(url));
        return { ok: true, json: async () => ({}) } as Response;
      })
    );

    const para = (text: string) => ({
      type: "paragraph",
      content: [{ type: "text", text }],
    });
    const doc = (...texts: string[]) => ({
      type: "doc",
      content: texts.map(para),
    });
    const base = doc("Intro stays.", "The assay failed at 68 percent.");
    const retest = comment("m1", "passed after retest", "failed at 68 percent");
    retest.content = JSON.stringify({
      deleteText: "failed at 68 percent",
      insertText: "passed after retest",
      reasoning: "retest",
      suggestionBase: base,
      suggestionIntent: doc("Intro stays.", "The assay passed after retest."),
    });
    const invalid = comment(
      "m2",
      "is invalid and will be repeated",
      "failed at 68 percent"
    );
    invalid.content = JSON.stringify({
      deleteText: "failed at 68 percent",
      insertText: "is invalid and will be repeated",
      reasoning: "invalid",
      suggestionBase: base,
      suggestionIntent: doc(
        "Intro stays.",
        "The assay is invalid and will be repeated."
      ),
    });

    const result = await acceptAllSuggestions({
      reportId: "report-1",
      section: "define",
      comments: [retest, invalid],
      sectionContent: { narrative: base },
    });

    expect(result.appliedIds).toEqual(["m1"]);
    expect(result.conflictedIds).toEqual(["m2"]);
    expect(result.skippedIds).toEqual([]);
    expect(urls.some((url) => url.includes("/comments/m2"))).toBe(false);

    urls.length = 0;
    const again = await acceptAllSuggestions({
      reportId: "report-1",
      section: "define",
      comments: [invalid],
      sectionContent: result.nextSection,
    });
    expect(again.appliedIds).toEqual([]);
    expect(again.conflictedIds).toEqual(["m2"]);
    expect(urls).toEqual([]);
  });

  it("lands a later CVP equipment heading after applying an earlier box", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({ ok: true, json: async () => ({}) }) as Response)
    );

    const firstFill = comment(
      "eq1",
      "",
      "Capacity",
      "cvp_equipment_sampling"
    );
    firstFill.contentPath = "items.0";
    firstFill.content = JSON.stringify({
      deleteText: "",
      insertText: "",
      reasoning: "fill",
      tableOperation: {
        kind: "edit_cells",
        tableIndex: 0,
        cells: [{ row: 1, col: 1, expectedText: "", insertText: "10k L" }],
      },
    });
    const headingEdit = comment(
      "eq2",
      "Glass Lined Reactor (GLR-1302)",
      "15.1 Equipment name (Equipment No.)",
      "cvp_equipment_sampling"
    );
    headingEdit.contentPath = "items.1";
    headingEdit.content = JSON.stringify({
      deleteText: "15.1 Equipment name (Equipment No.)",
      insertText: "15.1 Glass Lined Reactor (GLR-1302)",
      reasoning: "title",
    });

    const result = await acceptAllSuggestions({
      reportId: "report-1",
      section: "cvp_equipment_sampling",
      comments: [firstFill, headingEdit],
      sectionContent: {
        items: [cvpEquipmentSamplingSeed(1), cvpEquipmentSamplingSeed(1)],
      },
    });

    expect(result.appliedIds).toEqual(["eq1", "eq2"]);
    expect(result.skippedIds).toEqual([]);
    expect(JSON.stringify(result.nextSection)).toContain(
      "15.1 Glass Lined Reactor (GLR-1302)"
    );
  });

  it("applies overlapping suggestions recursively against the updated doc", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({ ok: true, json: async () => ({}) }) as Response)
    );

    const overlappingFirst = comment(
      "o1",
      "issue was seen",
      "a deviation was observed"
    );
    overlappingFirst.content = JSON.stringify({
      deleteText: "deviation was observed",
      insertText: "issue was seen",
      reasoning: "overlap-a",
    });
    const overlappingSecond = comment(
      "o2",
      "was logged. The result",
      "was observed. The result"
    );
    overlappingSecond.content = JSON.stringify({
      deleteText: "was observed. The result",
      insertText: "was logged. The result",
      reasoning: "overlap-b",
    });

    const result = await acceptAllSuggestions({
      reportId: "report-1",
      section: "define",
      comments: [overlappingFirst, overlappingSecond],
      sectionContent: structuredClone(sectionContent),
    });

    expect(result.appliedIds).toEqual(["o1"]);
    expect(result.skippedIds).toEqual(["o2"]);
    const text = JSON.stringify(result.nextSection);
    expect(text).toContain("issue was seen");
    expect(text).not.toContain("was logged");
  });

  it("stops the batch when a save fails", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        if (String(url).includes("/sections/")) {
          return { ok: false, status: 500 } as Response;
        }
        return { ok: true, json: async () => ({}) } as Response;
      })
    );

    const result = await acceptAllSuggestions({
      reportId: "report-1",
      section: "define",
      comments: [first, second],
      sectionContent: structuredClone(sectionContent),
    });

    expect(result.appliedIds).toEqual([]);
    expect(result.failedIds).toEqual(["c1", "c2"]);
    expect(result.skippedIds).toEqual([]);
  });

  it("previews applied content before the section PATCH", async () => {
    const order: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        if (String(url).includes("/sections/")) order.push("patch");
        return { ok: true, json: async () => ({}) } as Response;
      })
    );

    await acceptAllSuggestions({
      reportId: "report-1",
      section: "define",
      comments: [first, second],
      sectionContent: structuredClone(sectionContent),
      onPreview: (next) => {
        order.push("preview");
        expect(JSON.stringify(next)).toContain("on line FL-02");
      },
    });

    expect(order.slice(0, 2)).toEqual(["preview", "patch"]);
  });

  it("reverts the preview when the section PATCH fails", async () => {
    const original = structuredClone(sectionContent);
    const previews: Record<string, unknown>[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        if (String(url).includes("/sections/")) {
          return { ok: false, status: 500 } as Response;
        }
        return { ok: true, json: async () => ({}) } as Response;
      })
    );

    await acceptAllSuggestions({
      reportId: "report-1",
      section: "define",
      comments: [first, second],
      sectionContent: original,
      onPreview: (next) => {
        previews.push(next);
      },
    });

    expect(previews).toHaveLength(2);
    expect(JSON.stringify(previews[0])).toContain("on line FL-02");
    expect(previews[1]).toBe(original);
  });

  it("applies complementary edit_cells, insert_rows, and a paragraph together", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({ ok: true, json: async () => ({}) }) as Response)
    );

    const rowFill = comment("t1", "", "Fill row 1", "elr_responsibilities");
    rowFill.contentPath = "table";
    rowFill.content = JSON.stringify({
      deleteText: "",
      insertText: "",
      reasoning: "row-1",
      tableOperation: {
        kind: "edit_cells",
        tableIndex: 0,
        cells: [
          { row: 1, col: 0, expectedText: "", insertText: "1" },
          { row: 1, col: 1, expectedText: "", insertText: "QA" },
          { row: 1, col: 2, expectedText: "", insertText: "Approve the report" },
        ],
      },
    });

    const extraRows = comment("t2", "", "Insert rows 2–3", "elr_responsibilities");
    extraRows.contentPath = "table";
    extraRows.content = JSON.stringify({
      deleteText: "",
      insertText: "",
      reasoning: "rows-2-3",
      tableOperation: {
        kind: "insert_rows",
        tableIndex: 0,
        afterRow: 1,
        rows: [
          ["2", "Engineering", "Maintain the line"],
          ["3", "Production", "Operate the filling line"],
        ],
        expectedRowAtAfter: ["", "", ""],
      },
    });

    const assessment = comment(
      "t3",
      " Two further departments share line ownership.",
      "QA owns the report.",
      "elr_responsibilities"
    );

    const result = await acceptAllSuggestions({
      reportId: "report-1",
      section: "elr_responsibilities",
      comments: [rowFill, extraRows, assessment],
      sectionContent: {
        narrative: {
          type: "doc",
          content: [
            {
              type: "paragraph",
              content: [{ type: "text", text: "QA owns the report." }],
            },
          ],
        },
        table: seededTableDoc([...ELR_RESPONSIBILITIES_HEADERS]),
      },
    });

    expect(result.appliedIds).toEqual(["t1", "t2", "t3"]);
    expect(result.skippedIds).toEqual([]);
    const text = JSON.stringify(result.nextSection);
    expect(text).toContain("QA");
    expect(text).toContain("Engineering");
    expect(text).toContain("Production");
    expect(text).toContain("Two further departments share line ownership.");
  });

  it("applies a painted edit_cells preview together with insert_rows", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({ ok: true, json: async () => ({}) }) as Response)
    );

    const rowFill = comment("t1", "", "Fill row 1", "elr_responsibilities");
    rowFill.contentPath = "table";
    const fillOperation = {
      kind: "edit_cells" as const,
      tableIndex: 0,
      cells: [
        { row: 1, col: 0, expectedText: "", insertText: "1" },
        { row: 1, col: 1, expectedText: "", insertText: "QA" },
        { row: 1, col: 2, expectedText: "", insertText: "Approve the report" },
      ],
    };
    rowFill.content = JSON.stringify({
      deleteText: "",
      insertText: "",
      reasoning: "row-1",
      tableOperation: fillOperation,
    });

    const extraRows = comment("t2", "", "Insert rows 2–3", "elr_responsibilities");
    extraRows.contentPath = "table";
    extraRows.content = JSON.stringify({
      deleteText: "",
      insertText: "",
      reasoning: "rows-2-3",
      tableOperation: {
        kind: "insert_rows",
        tableIndex: 0,
        afterRow: 1,
        rows: [
          ["2", "Engineering", "Maintain the line"],
          ["3", "Production", "Operate the filling line"],
        ],
        expectedRowAtAfter: ["", "", ""],
      },
    });

    const seeded = seededTableDoc([...ELR_RESPONSIBILITIES_HEADERS]);
    const preview = buildTableOperationPreviewDoc(seeded, fillOperation, {
      id: "t1",
      authorId: "ai",
      status: "pending",
      createdAt: "2026-09-16T15:30:20.584Z",
      kind: "fix",
    });
    expect(preview.ok).toBe(true);
    if (!preview.ok) return;

    const result = await acceptAllSuggestions({
      reportId: "report-1",
      section: "elr_responsibilities",
      comments: [rowFill, extraRows],
      sectionContent: { table: preview.doc },
    });

    expect(result.appliedIds).toEqual(["t1", "t2"]);
    expect(result.skippedIds).toEqual([]);
    const text = JSON.stringify(result.nextSection);
    expect(text).toContain("QA");
    expect(text).toContain("Engineering");
    expect(text).toContain("Production");
    expect(text).not.toContain(suggestionInsertMarkName);
  });

  it("applies a filled-row edit_cells then insert_rows after that row", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({ ok: true, json: async () => ({}) }) as Response)
    );

    const modify = comment("t1", "", "Revise document number", "elr_responsibilities");
    modify.contentPath = "table";
    modify.content = JSON.stringify({
      deleteText: "",
      insertText: "",
      reasoning: "revise",
      tableOperation: {
        kind: "edit_cells",
        tableIndex: 0,
        cells: [
          {
            row: 1,
            col: 1,
            rowKey: "Existing Qualification",
            expectedText: "EQ-1",
            insertText: "EQ-1-REV",
          },
        ],
      },
    });

    const extraRows = comment("t2", "", "Insert the next document", "elr_responsibilities");
    extraRows.contentPath = "table";
    extraRows.content = JSON.stringify({
      deleteText: "",
      insertText: "",
      reasoning: "insert",
      tableOperation: {
        kind: "insert_rows",
        tableIndex: 0,
        afterRow: 1,
        afterRowKey: "Existing Qualification",
        rows: [["Design Qualification", "DQP-1", "Run the protocol"]],
        expectedRowAtAfter: ["Existing Qualification", "EQ-1", "Owns the protocol"],
      },
    });

    const filled = applyTableOperation(
      seededTableDoc([...ELR_RESPONSIBILITIES_HEADERS]),
      {
        kind: "edit_cells",
        tableIndex: 0,
        cells: [
          { row: 1, col: 0, insertText: "Existing Qualification" },
          { row: 1, col: 1, insertText: "EQ-1" },
          { row: 1, col: 2, insertText: "Owns the protocol" },
        ],
      }
    );
    expect(filled.ok).toBe(true);
    if (!filled.ok) return;

    const result = await acceptAllSuggestions({
      reportId: "report-1",
      section: "elr_responsibilities",
      comments: [modify, extraRows],
      sectionContent: {
        table: filled.doc,
      },
    });

    expect(result.appliedIds).toEqual(["t1", "t2"]);
    expect(result.skippedIds).toEqual([]);
    const text = JSON.stringify(result.nextSection);
    expect(text).toContain("EQ-1-REV");
    expect(text).toContain("Design Qualification");
    expect(text).toContain("DQP-1");
  });

  it("dismisses identity edit_cells as already_present instead of applying a no-op", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({ ok: true, json: async () => ({}) }) as Response)
    );

    const identity = comment("t1", "", "URS-13 Stage", "elr_responsibilities");
    identity.contentPath = "table";
    identity.content = JSON.stringify({
      deleteText: "",
      insertText: "",
      reasoning: "already empty",
      tableOperation: {
        kind: "edit_cells",
        tableIndex: 0,
        cells: [
          {
            row: 1,
            col: 0,
            rowKey: "",
            expectedText: "",
            insertText: "",
          },
        ],
      },
    });

    const result = await acceptAllSuggestions({
      reportId: "report-1",
      section: "elr_responsibilities",
      comments: [identity],
      sectionContent: { table: seededTableDoc([...ELR_RESPONSIBILITIES_HEADERS]) },
    });

    expect(result.appliedIds).toEqual([]);
    expect(result.skippedIds).toEqual([]);
    expect(result.dismissedIds).toEqual(["t1"]);
    expect(result.dismissedContent.t1).toContain("already_present");
  });

  it("dismisses a same-table leftover invalidated by an earlier apply", async () => {
    const urls: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        urls.push(String(url));
        return { ok: true, json: async () => ({}) } as Response;
      })
    );

    const firstDelete = comment(
      "t1",
      "",
      "delete report rows",
      "elr_responsibilities"
    );
    firstDelete.contentPath = "table";
    firstDelete.content = JSON.stringify({
      deleteText: "",
      insertText: "",
      reasoning: "delete-low",
      tableOperation: {
        kind: "delete_rows",
        tableIndex: 0,
        rows: [
          { row: 2, expectedCells: ["2", "QA", "Review"] },
          { row: 4, expectedCells: ["4", "QC", "Test"] },
        ],
      },
    });
    const leftoverDelete = comment(
      "t2",
      "",
      "delete later rows",
      "elr_responsibilities"
    );
    leftoverDelete.contentPath = "table";
    leftoverDelete.content = JSON.stringify({
      deleteText: "",
      insertText: "",
      reasoning: "delete-high",
      tableOperation: {
        kind: "delete_rows",
        tableIndex: 0,
        rows: [{ row: 5, expectedCells: ["5", "Stores", "Issue"] }],
      },
    });

    const result = await acceptAllSuggestions({
      reportId: "report-1",
      section: "elr_responsibilities",
      comments: [firstDelete, leftoverDelete],
      sectionContent: {
        table: tableDoc(
          [...ELR_RESPONSIBILITIES_HEADERS],
          [
            ["1", "Engineering", "Maintain"],
            ["2", "QA", "Review"],
            ["3", "Production", "Operate"],
            ["4", "QC", "Test"],
            ["5", "Stores", "Issue"],
          ]
        ),
      },
    });

    expect(result.appliedIds).toEqual(["t1"]);
    expect(result.dismissedIds).toEqual(["t2"]);
    expect(result.skippedIds).toEqual([]);
    expect(JSON.parse(result.dismissedContent.t2).resolutionReason).toBe(
      "superseded_by:t1"
    );
    expect(urls.some((url) => url.includes("/comments/t2"))).toBe(true);
  });

  it("still skips an unrelated locate failure next to a table apply", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({ ok: true, json: async () => ({}) }) as Response)
    );

    const firstDelete = comment(
      "t1",
      "",
      "delete report rows",
      "elr_responsibilities"
    );
    firstDelete.contentPath = "table";
    firstDelete.content = JSON.stringify({
      deleteText: "",
      insertText: "",
      reasoning: "delete-low",
      tableOperation: {
        kind: "delete_rows",
        tableIndex: 0,
        rows: [{ row: 2, expectedCells: ["2", "QA", "Review"] }],
      },
    });
    const leftover = comment(
      "c3",
      " missing",
      "this text is not in the document",
      "elr_responsibilities"
    );

    const result = await acceptAllSuggestions({
      reportId: "report-1",
      section: "elr_responsibilities",
      comments: [firstDelete, leftover],
      sectionContent: {
        narrative: {
          type: "doc",
          content: [
            {
              type: "paragraph",
              content: [{ type: "text", text: "QA owns the report." }],
            },
          ],
        },
        table: tableDoc(
          [...ELR_RESPONSIBILITIES_HEADERS],
          [
            ["1", "Engineering", "Maintain"],
            ["2", "QA", "Review"],
            ["3", "Production", "Operate"],
          ]
        ),
      },
    });

    expect(result.appliedIds).toEqual(["t1"]);
    expect(result.skippedIds).toEqual(["c3"]);
    expect(result.dismissedIds).toEqual([]);
  });
});

const measureFirst = comment(
  "m1",
  " using a calibrated gauge",
  "Measurements were taken",
  "measure"
);

const measureContent = {
  narrative: {
    type: "doc",
    content: [
      {
        type: "paragraph",
        content: [
          { type: "text", text: "Measurements were taken during the run." },
        ],
      },
    ],
  },
};

const REPORT_SECTIONS: Partial<Record<SectionType, Record<string, unknown>>> = {
  define: sectionContent,
  measure: measureContent,
};

describe("reportSuggestionQueues", () => {
  it("groups open suggestions by section in document order and skips empty ones", () => {
    const queues = reportSuggestionQueues(
      ["define", "measure", "analyze"],
      [measureFirst, first, second],
      []
    );

    expect(queues.map((q) => q.section)).toEqual(["define", "measure"]);
    expect(queues[0].comments.map((c) => c.id)).toEqual(["c1", "c2"]);
    expect(queues[1].comments.map((c) => c.id)).toEqual(["m1"]);
  });

  it("includes open suggestions on sections omitted from the card order", () => {
    const leftover = comment(
      "acro",
      " User Requirement Specification",
      "URS",
      "qsr_acronyms"
    );
    leftover.contentPath = "table";
    const queues = reportSuggestionQueues(
      ["qsr_objective"],
      [leftover],
      []
    );
    expect(queues.map((q) => q.section)).toEqual(["qsr_acronyms"]);
    expect(queues[0].comments.map((c) => c.id)).toEqual(["acro"]);
  });
});

describe("acceptAllSuggestionsInReport", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  function contents() {
    return structuredClone(REPORT_SECTIONS) as Record<
      string,
      Record<string, unknown>
    >;
  }

  it("applies suggestions across every section", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({ ok: true, json: async () => ({}) }) as Response)
    );
    const sections = contents();
    const settled: SectionType[] = [];

    const result = await acceptAllSuggestionsInReport({
      reportId: "report-1",
      sectionOrder: ["define", "measure"],
      comments: [first, second, measureFirst],
      evaluations: [],
      sectionContentFor: (section) => sections[section],
      onSectionSettled: (section, next) => {
        settled.push(section);
        sections[section] = next;
      },
    });

    expect(result.appliedIds).toEqual(["c1", "c2", "m1"]);
    expect(result.changedSections).toEqual(["define", "measure"]);
    expect(settled).toEqual(["define", "measure"]);
    expect(JSON.stringify(sections.define)).toContain("on line FL-02");
    expect(JSON.stringify(sections.measure)).toContain("using a calibrated gauge");
  });

  it("keeps going in later sections after one section fails to save", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        if (String(url).includes("/sections/define")) {
          return { ok: false, status: 500 } as Response;
        }
        return { ok: true, json: async () => ({}) } as Response;
      })
    );
    const sections = contents();

    const result = await acceptAllSuggestionsInReport({
      reportId: "report-1",
      sectionOrder: ["define", "measure"],
      comments: [first, second, measureFirst],
      evaluations: [],
      sectionContentFor: (section) => sections[section],
      onSectionSettled: (section, next) => {
        sections[section] = next;
      },
    });

    expect(result.failedIds).toEqual(["c1", "c2"]);
    expect(result.appliedIds).toEqual(["m1"]);
    expect(result.changedSections).toEqual(["measure"]);
  });

  it("runs each section's transition hooks even when nothing applies", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({ ok: true, json: async () => ({}) }) as Response)
    );
    const sections = contents();
    const started: SectionType[] = [];
    const ended: SectionType[] = [];

    await acceptAllSuggestionsInReport({
      reportId: "report-1",
      sectionOrder: ["define", "measure"],
      comments: [stale, measureFirst],
      evaluations: [],
      sectionContentFor: (section) => sections[section],
      onSectionStart: (section) => started.push(section),
      onSectionEnd: (section) => ended.push(section),
    });

    expect(started).toEqual(["define", "measure"]);
    expect(ended).toEqual(["define", "measure"]);
  });

  it("skips a section whose content is not loaded", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({ ok: true, json: async () => ({}) }) as Response)
    );
    const sections = contents();

    const result = await acceptAllSuggestionsInReport({
      reportId: "report-1",
      sectionOrder: ["define", "measure"],
      comments: [first, measureFirst],
      evaluations: [],
      sectionContentFor: (section) =>
        section === "define" ? undefined : sections[section],
    });

    expect(result.skippedIds).toContain("c1");
    expect(result.appliedIds).toEqual(["m1"]);
  });

  it("skips an identity card when Apply hits a duplicate document number", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        if (String(url).endsWith("/api/reports/report-1")) {
          return { ok: false, status: 409, json: async () => ({}) } as Response;
        }
        return { ok: true, json: async () => ({}) } as Response;
      })
    );
    const identity = comment("ident-1", "QSR/GLR-1301", "", "identity" as SectionType);
    identity.sectionId = null;
    identity.contentPath = "documentNo";
    identity.content = JSON.stringify({
      deleteText: "",
      insertText: "Report No.: QSR/GLR-1301",
      reasoning: "cover",
      identityOperation: {
        fields: [{ key: "documentNo", value: "QSR/GLR-1301" }],
      },
      suggestionBase: { documentNo: "" },
      suggestionIntent: { documentNo: "QSR/GLR-1301" },
    });

    const result = await acceptAllSuggestionsInReport({
      reportId: "report-1",
      sectionOrder: ["identity" as SectionType],
      comments: [identity],
      evaluations: [],
      sectionContentFor: () => undefined,
      documentType: "qualification_summary_report",
      identityCurrent: {
        documentNo: "",
        date: "2026-01-01T00:00:00.000Z",
        metadata: {},
      },
    });

    expect(result.skippedIds).toEqual(["ident-1"]);
    expect(result.appliedIds).toEqual([]);
  });
});

describe("dismissAllSuggestionsInReport", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it("dismisses open suggestions in every section", async () => {
    const urls: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        urls.push(String(url));
        return { ok: true, json: async () => ({}) } as Response;
      })
    );
    const sections = structuredClone(REPORT_SECTIONS) as Record<
      string,
      Record<string, unknown>
    >;

    const result = await dismissAllSuggestionsInReport({
      reportId: "report-1",
      sectionOrder: ["define", "measure"],
      comments: [first, second, measureFirst],
      evaluations: [],
      sectionContentFor: (section) => sections[section],
    });

    expect(result.appliedIds).toEqual(["c1", "c2", "m1"]);
    expect(urls.some((url) => url.includes("/comments/m1"))).toBe(true);
  });
});

describe("dismissAllSuggestions", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it("dismisses every remaining suggestion", async () => {
    const urls: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        urls.push(String(url));
        return { ok: true, json: async () => ({}) } as Response;
      })
    );

    const result = await dismissAllSuggestions({
      reportId: "report-1",
      section: "define",
      comments: [first, second],
      sectionContent: structuredClone(sectionContent),
    });

    expect(result.appliedIds).toEqual(["c1", "c2"]);
    expect(result.failedIds).toEqual([]);
    expect(urls.some((url) => url.includes("/comments/c1"))).toBe(true);
    expect(urls.some((url) => url.includes("/comments/c2"))).toBe(true);
  });
});
