import PizZip from "pizzip";
import { describe, expect, it } from "vitest";
import {
  assertDossierZipLimits,
  expandDossierUploadItems,
  mimeForFilename,
  unpackDossierZip,
} from "@/lib/dossier/client/zip-entries";
import type { DossierFileDto } from "@/lib/dossier/dto";
import {
  dossierFileDisplayState,
  folderSegments,
  isIgnorableDossierPath,
  readStateForFinalizeError,
} from "@/lib/dossier/file-status";
import { buildDossierFileTree, countFilesByState } from "@/lib/dossier/file-tree";

describe("dossierFileDisplayState", () => {
  it.each([
    [{ readState: "unsupported", assetStatus: null }, "could_not_read"],
    [{ readState: "encrypted", assetStatus: "failed" }, "could_not_read"],
    [{ readState: "pending", assetStatus: null }, "uploading"],
    [{ readState: "pending", assetStatus: "validating" }, "uploading"],
    [{ readState: "ok", assetStatus: "queued" }, "processing"],
    [{ readState: "ok", assetStatus: "processing" }, "processing"],
    [{ readState: "ok", assetStatus: "ready" }, "ready"],
    [{ readState: "pending", assetStatus: "ready" }, "processing"],
    [{ readState: "ok", assetStatus: "failed" }, "could_not_read"],
  ] as const)("%j → %s", (input, expected) => {
    expect(dossierFileDisplayState(input)).toBe(expected);
  });

  it("lists encrypted files as encrypted, not guessed", () => {
    expect(readStateForFinalizeError("PDF is password protected")).toBe("encrypted");
    expect(readStateForFinalizeError("Document is encrypted")).toBe("encrypted");
    expect(readStateForFinalizeError("Uploaded file size did not match")).toBe("failed");
  });
});

describe("dossier paths", () => {
  it("skips Finder / zip junk but keeps real documents", () => {
    expect(isIgnorableDossierPath("dossier/.DS_Store")).toBe(true);
    expect(isIgnorableDossierPath("__MACOSX/v1/._IFU.docx")).toBe(true);
    expect(isIgnorableDossierPath("v1/~$IFU.docx")).toBe(true);
    expect(isIgnorableDossierPath("v1/07_IFU.docx")).toBe(false);
    expect(isIgnorableDossierPath("scripts/gen_docs.py")).toBe(false);
  });

  it("splits folder segments and drops the filename", () => {
    expect(folderSegments("mock/v1/07_IFU.docx")).toEqual(["mock", "v1"]);
    expect(folderSegments("IFU.docx")).toEqual([]);
    expect(folderSegments("a\\b\\..\\c.pdf")).toEqual(["a", "b"]);
  });
});

describe("unpackDossierZip", () => {
  function zipBytes(entries: Record<string, string | Uint8Array>): Uint8Array {
    const zip = new PizZip();
    for (const [name, content] of Object.entries(entries)) zip.file(name, content);
    return zip.generate({ type: "uint8array", compression: "DEFLATE" });
  }

  it("roots entries under the zip name, unpacks nested zips, drops junk", () => {
    const inner = zipBytes({ "annex/PSUR.pdf": "%PDF-1.4" });
    const items = unpackDossierZip(
      zipBytes({
        "v1/07_IFU.docx": "docx",
        "v1/notes.txt": "txt",
        "__MACOSX/v1/._07_IFU.docx": "junk",
        "pms.zip": inner,
      }),
      "dossier"
    );
    expect(items.map((item) => item.relativePath).sort()).toEqual([
      "dossier/pms/annex/PSUR.pdf",
      "dossier/v1/07_IFU.docx",
      "dossier/v1/notes.txt",
    ]);
    const ifu = items.find((item) => item.relativePath.endsWith("07_IFU.docx"))!;
    expect(ifu.file.name).toBe("07_IFU.docx");
    expect(ifu.file.type).toBe(mimeForFilename("x.docx"));
    expect(items.find((item) => item.relativePath.endsWith("notes.txt"))!.file.type).toBe("");
  });

  it("rejects archives over the entry limit before inflating", () => {
    const zip = new PizZip();
    for (let i = 0; i < 5001; i += 1) zip.file(`f${i}.txt`, "x");
    expect(() => assertDossierZipLimits(zip, "big.zip")).toThrow(/more than 5000 entries/);
  });

  it("passes non-zip files through when expanding a selection", async () => {
    const pdf = new File(["%PDF"], "DoC.pdf", { type: "application/pdf" });
    const items = await expandDossierUploadItems([
      { file: pdf, relativePath: "dossier/DoC.pdf" },
      { file: new File(["x"], ".DS_Store"), relativePath: "dossier/.DS_Store" },
    ]);
    expect(items).toEqual([{ file: pdf, relativePath: "dossier/DoC.pdf" }]);
  });
});

describe("buildDossierFileTree", () => {
  const file = (id: string, folderId: string | null, state: DossierFileDto["state"] = "ready"): DossierFileDto => ({
    id,
    relativePath: id,
    extraPaths: [],
    filename: id,
    mimeType: "application/pdf",
    folderId,
    sizeBytes: 1,
    pageCount: null,
    state,
    error: null,
    uploadedAt: "2026-12-01T00:00:00.000Z",
    docNumber: null,
    revision: null,
    versionStatus: null,
  });

  it("nests folders, sorts naturally and counts files below each folder", () => {
    const tree = buildDossierFileTree(
      [
        { id: "root", parentId: null, name: "mock" },
        { id: "v2", parentId: "root", name: "v2" },
        { id: "v10", parentId: "root", name: "v10" },
        { id: "empty", parentId: "root", name: "empty" },
      ],
      [file("10_b.docx", "v2"), file("2_a.docx", "v2"), file("x.pdf", "v10"), file("loose.pdf", null)]
    );
    expect(tree.fileCount).toBe(4);
    expect(tree.files.map((f) => f.id)).toEqual(["loose.pdf"]);
    const mock = tree.folders[0]!;
    expect(mock.folders.map((f) => f.name)).toEqual(["v2", "v10"]);
    expect(mock.folders[0]!.files.map((f) => f.id)).toEqual(["2_a.docx", "10_b.docx"]);
  });

  it("counts files by display state", () => {
    expect(
      countFilesByState([file("a", null), file("b", null, "processing"), file("c", null, "could_not_read")])
    ).toEqual({ total: 3, uploading: 0, processing: 1, ready: 1, couldNotRead: 1 });
  });
});
