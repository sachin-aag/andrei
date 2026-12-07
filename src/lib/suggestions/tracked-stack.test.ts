/**
 * Tracked-change Apply on a field that already holds accepted revisions.
 *
 * Modelled on QA518-BIO-020 (7 Dec 2026): a draft_field redraft was applied
 * in tracked mode (old headers struck, new paragraph inserted, both accepted),
 * then a one-sentence propose_edit card was applied in tracked mode. The
 * second Apply struck and re-inserted the whole field, so the paragraph
 * doubled and the struck headers came back as live text.
 */
import { describe, expect, it } from "vitest";
import type { JSONContent } from "@tiptap/core";
import type { CommentRecord } from "@/types/report";
import { applySuggestionToContent } from "@/lib/suggestions/accept-suggestion";
import { getRichFieldValue } from "@/lib/suggestions/rich-field-value";
import { flattenForAnchor } from "@/lib/suggestions/locator";

const HEADERS = "Contact category Contact duration Rationale Reference Notes";
const PARAGRAPH =
  "The device is a surface device in contact with intact skin, with a cumulative contact duration of less than 24 hours, categorised per ISO 10993-1:2018 Table A.1.";
const SENTENCE =
  "No breached or compromised surfaces are expected during normal use, so no further contact category applies.";

type MarkStatus = "pending" | "accepted";

function mark(
  type: "suggestionInsert" | "suggestionDelete",
  id: string,
  status: MarkStatus = "accepted",
  authorId = "ai"
) {
  return {
    type,
    attrs: {
      id,
      authorId,
      status,
      createdAt: "2026-12-07T09:36:21.000Z",
      kind: "redraft",
    },
  };
}

function para(text: string, marks?: JSONContent["marks"]): JSONContent {
  return {
    type: "paragraph",
    content: [{ type: "text", text, ...(marks ? { marks } : {}) }],
  };
}

function doc(...content: JSONContent[]): JSONContent {
  return { type: "doc", content };
}

/** The field right after the tracked redraft (card rftkbjo5). */
function afterTrackedRedraft(): JSONContent {
  return doc(
    para(HEADERS, [mark("suggestionDelete", "rftkbjo5")]),
    para(PARAGRAPH, [mark("suggestionInsert", "rftkbjo5")])
  );
}

function hasAcceptedDelete(node: JSONContent): boolean {
  return (node.marks ?? []).some(
    (m) =>
      m.type === "suggestionDelete" &&
      (m.attrs as { status?: string } | undefined)?.status === "accepted"
  );
}

/** Text a reader sees: accepted deletions are gone, everything else stays. */
function liveText(node: JSONContent): string {
  if (node.type === "text") return hasAcceptedDelete(node) ? "" : (node.text ?? "");
  const inner = (node.content ?? []).map(liveText).join("");
  return node.type === "paragraph" || node.type === "heading" ? `${inner}\n` : inner;
}

function countOf(haystack: string, needle: string): number {
  return haystack.split(needle).length - 1;
}

function marksWithId(node: JSONContent, id: string, type: string): string[] {
  const out: string[] = [];
  const walk = (n: JSONContent) => {
    if (
      n.type === "text" &&
      (n.marks ?? []).some(
        (m) => m.type === type && (m.attrs as { id?: string } | undefined)?.id === id
      )
    ) {
      out.push(n.text ?? "");
    }
    n.content?.forEach(walk);
  };
  walk(node);
  return out;
}

function card(
  id: string,
  base: JSONContent,
  intent: JSONContent,
  insertText: string
): CommentRecord {
  return {
    id,
    reportId: "r1",
    parentId: null,
    sectionId: "s1",
    section: "body",
    authorId: "ai",
    content: JSON.stringify({
      deleteText: "",
      insertText,
      reasoning: "add a sentence",
      suggestionBase: base,
      suggestionIntent: intent,
    }),
    anchorText: PARAGRAPH,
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
    createdAt: "2026-12-07T09:38:38.000Z",
  };
}

function applyTracked(field: JSONContent, comment: CommentRecord): JSONContent {
  const result = applySuggestionToContent({
    section: "body",
    comment,
    sectionContent: { narrative: field },
    applyMode: "tracked_change",
  });
  if (!result.ok) throw new Error(`apply failed: ${result.reason}`);
  return getRichFieldValue(result.nextSection, "narrative");
}

function applyFinal(field: JSONContent, comment: CommentRecord): JSONContent {
  const result = applySuggestionToContent({
    section: "body",
    comment,
    sectionContent: { narrative: field },
    applyMode: "final",
  });
  if (!result.ok) throw new Error(`apply failed: ${result.reason}`);
  return getRichFieldValue(result.nextSection, "narrative");
}

/** Card frozen from the stored field, marks included (buildSuggestionRecord). */
function addSentenceCardWithMarks(id: string, field: JSONContent, sentence = SENTENCE) {
  const intent = structuredClone(field);
  intent.content = [...(intent.content ?? []), para(sentence)];
  return card(id, structuredClone(field), intent, sentence);
}

/** Card whose base holds the struck headers as plain text (the incident row). */
function addSentenceCardPlain(id: string) {
  const base = doc(para(HEADERS), para(PARAGRAPH));
  const intent = doc(para(HEADERS), para(PARAGRAPH), para(SENTENCE));
  return card(id, base, intent, SENTENCE);
}

describe("tracked Apply on a field with accepted revisions", () => {
  for (const [label, makeCard] of [
    ["base frozen with marks", () => addSentenceCardWithMarks("rvf6j005", afterTrackedRedraft())],
    ["base frozen as plain text", () => addSentenceCardPlain("rvf6j005")],
  ] as const) {
    describe(label, () => {
      it("adds one insert and no delete for a one-sentence card", () => {
        const next = applyTracked(afterTrackedRedraft(), makeCard());
        expect(marksWithId(next, "rvf6j005", "suggestionInsert").join("")).toBe(SENTENCE);
        expect(marksWithId(next, "rvf6j005", "suggestionDelete")).toEqual([]);
      });

      it("keeps the redraft paragraph once and the headers deleted", () => {
        const next = applyTracked(afterTrackedRedraft(), makeCard());
        const json = JSON.stringify(next);
        expect(countOf(json, PARAGRAPH)).toBe(1);
        expect(countOf(json, HEADERS)).toBe(1);
        expect(liveText(next)).not.toContain(HEADERS);
        expect(liveText(next)).toBe(`\n${PARAGRAPH}\n${SENTENCE}\n`);
      });

      it("grows by about the sentence, not by the field", () => {
        const before = JSON.stringify(afterTrackedRedraft()).length;
        const next = applyTracked(afterTrackedRedraft(), makeCard());
        expect(JSON.stringify(next).length).toBeLessThan(before + SENTENCE.length + 400);
      });
    });
  }

  it("four stacked cards grow linearly and never duplicate", () => {
    let field = afterTrackedRedraft();
    const sizes = [JSON.stringify(field).length];
    for (let i = 1; i <= 4; i++) {
      const sentence = `Stacked sentence number ${i} about the contact category.`;
      field = applyTracked(field, addSentenceCardWithMarks(`c${i}`, field, sentence));
      sizes.push(JSON.stringify(field).length);
      const json = JSON.stringify(field);
      expect(countOf(json, PARAGRAPH)).toBe(1);
      expect(countOf(json, HEADERS)).toBe(1);
      expect(countOf(liveText(field), sentence)).toBe(1);
    }
    const growth = sizes.slice(1).map((s, i) => s - sizes[i]!);
    expect(Math.max(...growth)).toBeLessThan(Math.min(...growth) * 1.2);
  });

  it("anchors ignore struck text", () => {
    // The headers only survive as deleted text; a reader must not see them,
    // so an anchor on them is not found rather than ambiguous or matched.
    const field = doc(
      para(HEADERS, [mark("suggestionDelete", "r0")]),
      para(HEADERS),
      para(PARAGRAPH)
    );
    expect(countOf(flattenForAnchor(field).text, HEADERS)).toBe(1);
  });

  it("tracked and final Apply agree on the live text (oracle)", () => {
    const start = afterTrackedRedraft();
    const edits: Array<[string, (f: JSONContent) => JSONContent]> = [
      ["append paragraph", (f) => ({ ...f, content: [...(f.content ?? []), para(SENTENCE)] })],
      [
        "reword inside paragraph",
        (f) => ({
          ...f,
          content: (f.content ?? []).map((b) =>
            liveText(b).includes("surface device")
              ? para(PARAGRAPH.replace("surface device", "skin-contacting surface device"), [
                  mark("suggestionInsert", "rftkbjo5"),
                ])
              : b
          ),
        }),
      ],
      [
        "remove paragraph",
        (f) => ({
          ...f,
          content: (f.content ?? []).filter((b) => !liveText(b).includes("surface device")),
        }),
      ],
    ];
    for (const [label, edit] of edits) {
      const intent = edit(structuredClone(start));
      const tracked = applyTracked(start, card(`o-${label}`, structuredClone(start), intent, ""));
      const final = applyFinal(start, card(`o-${label}`, structuredClone(start), intent, ""));
      // A removed block stays in tracked mode as an empty, struck shell.
      const lines = (f: JSONContent) => liveText(f).split("\n").filter(Boolean);
      expect(lines(tracked), label).toEqual(lines(final));
    }
  });

  it("two rewordings of one sentence, applied back to back, keep one (BEP run)", () => {
    // QA518-BIO-020 purpose section: a formal reword card, then a concise
    // reword card of the same sentence from a later turn, both frozen from the
    // same field and applied 68 ms apart (Apply all) in tracked mode.
    const ORIGINAL = "This plan describes how we check the device is safe for skin contact.";
    const FORMAL = "This plan defines the biological safety evaluation of the device for skin contact.";
    const CONCISE = "This plan covers the device's biological safety for skin contact.";
    const start = doc(para(ORIGINAL), para(PARAGRAPH));
    const formal = card("formal", structuredClone(start), doc(para(FORMAL), para(PARAGRAPH)), FORMAL);
    const concise = card("concise", structuredClone(start), doc(para(CONCISE), para(PARAGRAPH)), CONCISE);

    let field = applyTracked(start, formal);
    const second = applySuggestionToContent({
      section: "body",
      comment: concise,
      sectionContent: { narrative: field },
      applyMode: "tracked_change",
    });
    if (second.ok) field = getRichFieldValue(second.nextSection, "narrative");

    const live = liveText(field);
    expect(live).toContain(FORMAL);
    expect(live).not.toContain(CONCISE);
    expect(live).not.toContain(ORIGINAL);
    expect(countOf(JSON.stringify(field), PARAGRAPH)).toBe(1);
    // The second card conflicts on the same words and changes nothing.
    expect(marksWithId(field, "concise", "suggestionInsert")).toEqual([]);
    expect(marksWithId(field, "formal", "suggestionDelete").join("")).toBe(
      "describes how we check the device is safe"
    );
  });

  it("a human pending insert stays visible and unmarked by the AI", () => {
    const start = doc(
      para(PARAGRAPH),
      para("Reviewer note.", [mark("suggestionInsert", "h1", "pending", "user-1")])
    );
    const next = applyTracked(start, addSentenceCardWithMarks("c-h", start));
    expect(liveText(next)).toContain("Reviewer note.");
    expect(marksWithId(next, "h1", "suggestionInsert")).toEqual(["Reviewer note."]);
  });
});
