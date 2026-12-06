import { MOCK_DOSSIER_DIR } from "@/lib/dossier/eval/mock-dossier";
import { applyDocxPatch, listDocxParagraphs } from "@/lib/dossier/patch/docx-patch";
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  docxBufferToPreviewHtml,
  openAnchorsInNewTab,
} from "@/lib/attachments/docx-preview";

const docxFixture = path.join(
  process.cwd(),
  "docs",
  "sample_files",
  "Investigation  DEV-PK-25-002.docx"
);

describe("openAnchorsInNewTab", () => {
  it("adds target=_blank and rel to external anchors", () => {
    const html = openAnchorsInNewTab(
      `<p>See <a href="https://example.com/path">docs</a> and <a href='http://example.org'>here</a>.</p>`
    );
    expect(html).toContain(
      `<a href="https://example.com/path" target="_blank" rel="noopener noreferrer">`
    );
    expect(html).toContain(
      `<a href='http://example.org' target="_blank" rel="noopener noreferrer">`
    );
  });

  it("leaves in-document fragment links alone", () => {
    const html = openAnchorsInNewTab(`<a href="#section-2">Jump</a>`);
    expect(html).toBe(`<a href="#section-2">Jump</a>`);
  });

  it("replaces an existing target/rel so links always escape the preview", () => {
    const html = openAnchorsInNewTab(
      `<a href="https://example.com" target="_self" rel="nofollow">x</a>`
    );
    expect(html).toBe(
      `<a href="https://example.com" target="_blank" rel="noopener noreferrer">x</a>`
    );
  });
});

describe("docxBufferToPreviewHtml", () => {
  it("renders a self-contained HTML document with the converted body", async () => {
    const buffer = fs.readFileSync(docxFixture);
    const html = await docxBufferToPreviewHtml(buffer, { title: "My Report.docx" });

    expect(html.startsWith("<!doctype html")).toBe(true);
    expect(html).toContain("<body>");
    // Body carries converted content (mammoth emits paragraphs for a real doc).
    expect(html).toMatch(/<p>|<h[1-6]>|<table>/);
    // No external resources — safe for a strict CSP / sandboxed iframe.
    expect(html).not.toMatch(/<script/i);
  });

  it("escapes the title to prevent markup injection via the filename", async () => {
    const buffer = fs.readFileSync(docxFixture);
    const html = await docxBufferToPreviewHtml(buffer, {
      title: '<img src=x onerror=alert(1)>.docx',
    });
    expect(html).toContain("&lt;img src=x onerror=alert(1)&gt;.docx");
    expect(html).not.toContain("<img src=x onerror=alert(1)>");
  });
});

describe("docxBufferToPreviewHtml with tracked changes", () => {
  const ifu = fs.readFileSync(path.join(MOCK_DOSSIER_DIR, "v1/07_ND-LB-201_Instructions_for_use.docx"));
  const intended = listDocxParagraphs(ifu).find((p) => p.text.includes("and rectal swabs collected"))!;
  const rectalRow = listDocxParagraphs(ifu).find((p) => p.text === "Rectal swab")!;
  const { buffer: patched } = applyDocxPatch(
    ifu,
    [
      { kind: "replace", paragraph: intended.index, find: "vaginal swabs, endocervical swabs and rectal swabs collected", replace: "vaginal swabs and endocervical swabs collected" },
      { kind: "delete_row", paragraph: rectalRow.index },
    ],
    { author: "Andrei (AI-drafted)", date: "2026-12-06T12:00:00Z", comment: "AI-generated text (EU AI Act Art. 50(2))" }
  );

  it("shows insertions, deletions (including a deleted table row) and the comment", async () => {
    const html = await docxBufferToPreviewHtml(patched, { trackedChanges: true });
    expect(html).toMatch(/<del>[^<]*rectal<\/del>/);
    expect(html).toMatch(/<ins>[^<]*and endocervical<\/ins>/);
    expect(html).toMatch(/<del>Rectal swab<\/del>/);
    expect(html).toContain("Art. 50(2)");
  });

  it("keeps the plain preview unchanged: accepted text, no markup", async () => {
    const html = await docxBufferToPreviewHtml(patched);
    expect(html).not.toContain("<del>");
    expect(html).not.toContain("Art. 50(2)");
  });
});
