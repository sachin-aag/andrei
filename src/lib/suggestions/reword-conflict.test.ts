/**
 * A card that rewords a sentence is only valid against the sentence it was
 * written for. When that sentence has changed since (another card was
 * applied, or the engineer edited it), Apply must not word-merge the two
 * rewordings into a sentence nobody proposed. The card is conflicted and
 * writes nothing until the user picks Apply anyway, Regenerate, or Dismiss.
 *
 * Modelled on QA518-BIO-020 (7 Dec 2026): a formal and a concise rewording of
 * the same purpose sentence, frozen from the same field and applied 68 ms
 * apart by Apply all in tracked mode.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import type { JSONContent } from "@tiptap/core";
import type { CommentRecord } from "@/types/report";
import { mergeField } from "@/lib/suggestions/three-way-merge";
import { applySuggestionToContent } from "@/lib/suggestions/accept-suggestion";
import { acceptAllSuggestions } from "@/lib/suggestions/bulk-suggestions";
import { getRichFieldValue } from "@/lib/suggestions/rich-field-value";
import { liveView } from "@/lib/tiptap/live-view";
import { richJsonToPlainText } from "@/lib/tiptap/rich-text";

const ORIGINAL = "This plan describes how we check the device is safe for skin contact.";
const EVALUATE =
  "This plan describes how we evaluate whether the device is biologically safe for skin contact.";
const PROLONGED =
  "This plan describes how we check the device is safe for prolonged skin contact under ISO 10993.";
const SPLICE =
  "This plan describes how we evaluate whether the device is biologically safe for prolonged skin contact under ISO 10993.";
const FORMAL = "This plan defines the biological safety evaluation of the device for skin contact.";
const CONCISE = "This plan covers the device's biological safety for skin contact.";
const NEXT = "The device is a surface device in contact with intact skin.";

const para = (text: string): JSONContent => ({
  type: "paragraph",
  content: [{ type: "text", text }],
});
const doc = (...texts: string[]): JSONContent => ({ type: "doc", content: texts.map(para) });
const live = (field: JSONContent) => richJsonToPlainText(liveView(field)).trim();

function card(id: string, base: JSONContent, intent: JSONContent): CommentRecord {
  return {
    id,
    reportId: "r1",
    parentId: null,
    sectionId: "s1",
    section: "body",
    authorId: "ai",
    content: JSON.stringify({
      deleteText: "",
      insertText: "",
      reasoning: id,
      suggestionBase: base,
      suggestionIntent: intent,
    }),
    anchorText: "",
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
    createdAt: `2026-12-07T09:40:0${id.length % 10}.000Z`,
  };
}

type Mode = "final" | "tracked_change";

function apply(field: JSONContent, comment: CommentRecord, mode: Mode, force = false) {
  return applySuggestionToContent({
    section: "body",
    comment,
    sectionContent: { narrative: field },
    applyMode: mode,
    force,
  });
}

function applied(field: JSONContent, comment: CommentRecord, mode: Mode, force = false) {
  const result = apply(field, comment, mode, force);
  if (!result.ok) throw new Error(`apply failed: ${result.reason}`);
  return getRichFieldValue(result.nextSection, "narrative");
}

describe("mergeField: rewordings of one sentence", () => {
  it("does not splice two rewordings that change different words", () => {
    const result = mergeField(doc(ORIGINAL), doc(EVALUATE), doc(PROLONGED));
    expect(result.status).toBe("conflict");
    expect(richJsonToPlainText(result.merged as JSONContent)).not.toContain(SPLICE);
    if (result.status !== "conflict") return;
    expect(result.conflicts).toEqual([
      { blockId: expect.any(String), baseText: ORIGINAL, currentText: EVALUATE, intentText: PROLONGED },
    ]);
  });

  it("still merges two one-word fixes in the same sentence", () => {
    const base = doc("The sampel was stored at room temperture for two days.");
    const current = doc("The sample was stored at room temperture for two days.");
    const intent = doc("The sampel was stored at room temperature for two days.");
    const result = mergeField(base, current, intent);
    expect(result.status).toBe("clean");
    expect(richJsonToPlainText(result.merged as JSONContent).trim()).toBe(
      "The sample was stored at room temperature for two days."
    );
  });

  it("still merges rewordings of different sentences in one paragraph", () => {
    const base = doc(`${ORIGINAL} ${NEXT}`);
    const current = doc(`${EVALUATE} ${NEXT}`);
    const intent = doc(`${ORIGINAL} The device touches intact skin only, as a surface device.`);
    const result = mergeField(base, current, intent);
    expect(result.status).toBe("clean");
    expect(richJsonToPlainText(result.merged as JSONContent).trim()).toBe(
      `${EVALUATE} The device touches intact skin only, as a surface device.`
    );
  });

  it("with the card as winner, takes the card's sentence whole (Apply anyway)", () => {
    const result = mergeField(doc(ORIGINAL), doc(EVALUATE), doc(PROLONGED), {
      conflictWinner: "intent",
    });
    expect(richJsonToPlainText(result.merged as JSONContent).trim()).toBe(PROLONGED);
  });
});

describe.each<Mode>(["final", "tracked_change"])("Apply in %s mode", (mode) => {
  const start = doc(ORIGINAL, NEXT);

  it("the second of two different-word rewordings is conflicted and writes nothing", () => {
    const first = card("evaluate", start, doc(EVALUATE, NEXT));
    const second = card("prolonged", start, doc(PROLONGED, NEXT));
    const field = applied(start, first, mode);
    const result = apply(field, second, mode);
    expect(result).toMatchObject({ ok: false, reason: "conflict" });
    expect(live(field)).toContain(EVALUATE);
  });

  it("the BEP pair: concise after formal is conflicted, no splice", () => {
    const formal = card("formal", start, doc(FORMAL, NEXT));
    const concise = card("concise", start, doc(CONCISE, NEXT));
    const field = applied(start, formal, mode);
    expect(apply(field, concise, mode)).toMatchObject({ ok: false, reason: "conflict" });
  });

  it("Apply anyway replaces the current sentence with the card's", () => {
    const formal = card("formal", start, doc(FORMAL, NEXT));
    const concise = card("concise", start, doc(CONCISE, NEXT));
    const field = applied(applied(start, formal, mode), concise, mode, true);
    expect(live(field).replace(/\s+/g, " ")).toBe(`${CONCISE} ${NEXT}`);
  });
});

describe("Apply all with two rewordings of one sentence", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("applies the first, leaves the second open as conflicted", async () => {
    const urls: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        urls.push(String(url));
        return { ok: true, json: async () => ({}) } as Response;
      })
    );
    const start = doc(ORIGINAL, NEXT);
    const result = await acceptAllSuggestions({
      reportId: "r1",
      section: "body",
      comments: [card("formal", start, doc(FORMAL, NEXT)), card("concise", start, doc(CONCISE, NEXT))],
      sectionContent: { narrative: start },
      applyMode: "tracked_change",
    });
    expect(result.appliedIds).toEqual(["formal"]);
    expect(result.conflictedIds).toEqual(["concise"]);
    expect(urls.some((url) => url.includes("/comments/concise"))).toBe(false);
    expect(live(getRichFieldValue(result.nextSection, "narrative"))).toContain(FORMAL);
  });
});

describe("conflict passages", () => {
  it("shows two inserts at the same spot with the sentence they follow", () => {
    const formal = `${ORIGINAL}This document defines the evaluation.`;
    const concise = `${ORIGINAL}This document covers safety.`;
    const result = mergeField(doc(ORIGINAL), doc(formal), doc(concise));
    expect(result.status).toBe("conflict");
    if (result.status !== "conflict") return;
    expect(result.conflicts[0]).toMatchObject({
      baseText: ORIGINAL,
      currentText: formal,
      intentText: concise,
    });
  });
});
