/**
 * Mock-dossier generator (plan 2, P6): spec → DOCX files, answer key,
 * held-out key, slot labels, and a zip to upload.
 *
 *   pnpm exec tsx scripts/dossier/generate-mock.ts toy-dossier [--out dir]
 *
 * Keys are written next to the spec (committed; a test fails if they drift
 * from the spec). DOCX files and the zip go to --out (default: the spec's
 * folder), so uploads use exactly what the eval scores.
 */
import fs from "node:fs";
import path from "node:path";
import PizZip from "pizzip";
import { MOCK_SPECS } from "@/lib/dossier/eval/mock-specs";
import { answerKeyFromSpec, renderMockDocx, slotLabelsFromSpec, type MockSpec } from "@/lib/dossier/eval/mock-spec";

const FIXTURES = "src/lib/dossier/__fixtures__";

/** The committed JSON files of a spec, as text. */
export function generatedKeys(spec: MockSpec): Record<string, string> {
  const { key, heldOut } = answerKeyFromSpec(spec);
  const json = (value: unknown) => `${JSON.stringify(value, null, 2)}\n`;
  return { "answer-key.json": json(key), "held-out.json": json(heldOut), "slot-labels.json": json(slotLabelsFromSpec(spec)) };
}

function main() {
  const [name, ...rest] = process.argv.slice(2).filter((a) => a !== "--");
  const spec = name ? MOCK_SPECS[name] : undefined;
  if (!spec) throw new Error(`Usage: generate-mock.ts <${Object.keys(MOCK_SPECS).join("|")}> [--out dir]`);
  const outIndex = rest.indexOf("--out");
  const keyDir = path.join(FIXTURES, spec.name);
  const outDir = outIndex >= 0 ? rest[outIndex + 1]! : keyDir;
  fs.mkdirSync(keyDir, { recursive: true });
  for (const [file, text] of Object.entries(generatedKeys(spec))) fs.writeFileSync(path.join(keyDir, file), text);
  const zip = new PizZip();
  for (const doc of spec.documents) {
    const buffer = renderMockDocx(doc);
    fs.mkdirSync(path.join(outDir, path.dirname(doc.file)), { recursive: true });
    fs.writeFileSync(path.join(outDir, doc.file), buffer);
    zip.file(`${spec.name}/${doc.file}`, buffer, { date: new Date(2026, 0, 1), binary: true });
  }
  const zipPath = path.join(outDir, `${spec.name}.zip`);
  fs.writeFileSync(zipPath, zip.generate({ type: "nodebuffer", compression: "DEFLATE" }) as Buffer);
  console.log(`${spec.name}: ${spec.documents.length} documents, ${spec.issues.length} planted + ${spec.heldOut.length} held-out issues → ${zipPath}`);
}

if (process.argv[1]?.endsWith("generate-mock.ts")) main();
