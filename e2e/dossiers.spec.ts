import fs from "node:fs";
import path from "node:path";
import PizZip from "pizzip";
import { expect, test, type Page } from "@playwright/test";
import { loginAsEngineer } from "./helpers/auth";
import { expandPrimaryNav, primaryNav } from "./helpers/workspace";

/**
 * Dossier gap checker CP1 (docs/dossier-gap-checker-plan.md §6): create a
 * dossier, fill the scope, upload the mock dossier, work the queue.
 * Requires the demo pack (dossiersEnabled).
 */

test.describe.configure({ mode: "serial" });

async function deleteDossier(page: Page, dossierId: string) {
  await page.request.delete(`/api/dossiers/${dossierId}`).catch(() => undefined);
}

function uniqueDossierName(prefix = "E2E dossier") {
  return `${prefix} ${Date.now().toString(36)}`;
}

const MOCK_DIR = path.join(process.cwd(), "src/lib/dossier/__fixtures__/mock-dossier");

/**
 * The synthetic mock dossier as a zip: v1 (13) + v2 (4) DOCX, a byte-identical
 * copy of the index in another folder, and a script file nobody can read.
 */
function buildMockDossierZip(): Buffer {
  const zip = new PizZip();
  for (const version of ["v1", "v2"]) {
    for (const name of fs.readdirSync(path.join(MOCK_DIR, version))) {
      zip.file(`${version}/${name}`, fs.readFileSync(path.join(MOCK_DIR, version, name)));
    }
  }
  zip.file(
    "copies/00_ND-TD-000_Document_index.docx",
    fs.readFileSync(path.join(MOCK_DIR, "v1/00_ND-TD-000_Document_index.docx"))
  );
  zip.file("scripts/gen_docs.py", "print('synthetic generator')\n");
  zip.file("__MACOSX/v1/._00_ND-TD-000_Document_index.docx", "junk");
  return zip.generate({ type: "nodebuffer", compression: "DEFLATE" });
}

async function createDossierViaUi(page: Page, name: string): Promise<string> {
  await page.goto("/dossiers");
  await page.getByTestId("new-dossier").click();
  await page.getByLabel("Dossier name").fill(name);
  await page.getByRole("button", { name: "Create dossier" }).click();
  await expect(page).toHaveURL(/\/dossiers\/[^/]+\/scope$/, { timeout: 30_000 });
  const match = /\/dossiers\/([^/]+)\/scope$/.exec(page.url());
  if (!match) throw new Error(`Unexpected URL ${page.url()}`);
  return match[1]!;
}

test.describe("dossiers", () => {
  let dossierId: string | null = null;

  test.beforeEach(async ({ page }) => {
    await loginAsEngineer(page);
  });

  test.afterEach(async ({ page }) => {
    if (dossierId) await deleteDossier(page, dossierId);
    dossierId = null;
  });

  test("Dossiers is in the primary nav on the demo pack", async ({ page }) => {
    await expandPrimaryNav(page);
    await primaryNav(page).getByRole("link", { name: "Dossiers" }).click();
    await expect(page).toHaveURL(/\/dossiers$/);
    await expect(page.getByRole("heading", { name: "Dossiers", level: 1 })).toBeVisible();
  });

  test("creates, renames and deletes a dossier", async ({ page }) => {
    const name = uniqueDossierName();
    dossierId = await createDossierViaUi(page, name);
    await expect(page.getByTestId("dossier-name")).toHaveText(name);

    await page.getByRole("link", { name: "Overview" }).click();
    await expect(page.getByTestId("dossier-onboarding-steps")).toContainText("Confirm the scope");

    const renamed = `${name} (renamed)`;
    await page.getByRole("button", { name: "Dossier actions" }).click();
    await page.getByRole("menuitem", { name: "Rename" }).click();
    await page.getByLabel("Dossier name").fill(renamed);
    await page.getByRole("button", { name: "Save" }).click();
    await expect(page.getByTestId("dossier-name")).toHaveText(renamed);

    await page.goto("/dossiers");
    await expect(page.getByTestId("dossier-list")).toContainText(renamed);

    await page.getByRole("link", { name: renamed }).click();
    await page.getByRole("button", { name: "Dossier actions" }).click();
    await page.getByRole("menuitem", { name: "Delete dossier" }).click();
    await page.getByRole("button", { name: "Delete", exact: true }).click();
    await expect(page).toHaveURL(/\/dossiers$/);
    await expect(page.getByText(renamed)).toHaveCount(0);
    dossierId = null;
  });

  test("uploads the mock dossier zip: folders kept, duplicate collapsed, unreadable listed", async ({ page }) => {
    dossierId = await createDossierViaUi(page, uniqueDossierName("Upload"));
    await page.getByRole("link", { name: "Documents" }).click();
    await page.getByTestId("dossier-file-input").setInputFiles({
      name: "mock-dossier.zip",
      mimeType: "application/zip",
      buffer: buildMockDossierZip(),
    });

    await expect(page.getByTestId("dossier-upload-progress")).toContainText("Uploaded 19 / 19", {
      timeout: 90_000,
    });
    const counts = page.getByTestId("dossier-file-counts");
    await expect(counts).toContainText("18 files", { timeout: 30_000 });
    await expect(counts).toContainText("17 read", { timeout: 60_000 });
    await expect(counts).toContainText("1 could not read");

    const unreadable = page.getByTestId("dossier-could-not-read");
    await expect(unreadable).toContainText("mock-dossier/scripts/gen_docs.py");
    await expect(unreadable).toContainText("Not a supported file type");

    const tree = page.getByTestId("dossier-file-tree");
    await expect(tree.getByRole("button", { name: /mock-dossier/ })).toBeVisible();
    await expect(tree.getByRole("button", { name: /^v1/ })).toBeVisible();
    await expect(tree.getByRole("button", { name: /^v2/ })).toBeVisible();
    await expect(tree).toContainText("+1 identical copy");

    // Overview reflects the upload.
    await page.getByRole("link", { name: "Overview" }).click();
    await expect(page.getByTestId("dossier-onboarding-steps")).toContainText("18 files uploaded, 1 could not be read");
  });

  test("scope form: class drives slots, confirm needs identity fields", async ({ page }) => {
    dossierId = await createDossierViaUi(page, uniqueDossierName("Scope"));
    const slots = page.getByTestId("dossier-applicable-slots");
    const form = page.getByTestId("dossier-scope-form");

    await page.getByRole("radio", { name: "C" }).click();
    await expect(slots.locator('[data-slot="ssp"]')).toBeVisible();
    await expect(slots.locator('[data-slot="pms_report_psur"]')).toContainText("PSUR");
    await page.getByRole("radio", { name: "B" }).click();
    await expect(slots.locator('[data-slot="ssp"]')).toHaveCount(0);
    await expect(slots.locator('[data-slot="pms_report_psur"]')).toContainText("PMS report");
    await page.getByRole("radio", { name: "C" }).click();

    const confirm = page.getByRole("button", { name: "Confirm scope" });
    await expect(confirm).toBeDisabled();
    await form.getByLabel("Manufacturer name").fill("Neckar Diagnostics GmbH");
    await form.getByLabel("Basic UDI-DI(s) in scope").fill("TEST-BUDI-NDX-CTNG-01");
    await form.getByLabel("Classification rule").fill("Annex VIII, Rule 3(a)");
    await form.getByLabel("Notified body number").fill("9999");
    await expect(confirm).toBeEnabled();
    await confirm.click();

    // No files yet: confirming moves on to the upload step.
    await expect(page).toHaveURL(/\/documents$/, { timeout: 30_000 });
    await expect(page.getByTestId("dossier-name").locator("..")).toContainText("Class C");
    await page.getByRole("link", { name: "Scope" }).click();
    await expect(page.getByTestId("dossier-scope-status")).toContainText("Confirmed");
  });

  test("scope pre-fill from uploaded documents shows sources and conflicts", async ({ page }) => {
    dossierId = await createDossierViaUi(page, uniqueDossierName("Prefill"));
    await page.getByRole("link", { name: "Documents" }).click();
    await page.getByTestId("dossier-file-input").setInputFiles({
      name: "mock-dossier.zip",
      mimeType: "application/zip",
      buffer: buildMockDossierZip(),
    });
    await expect(page.getByTestId("dossier-file-counts")).toContainText("17 read", { timeout: 90_000 });

    await page.getByRole("link", { name: "Scope" }).click();
    await page.getByRole("button", { name: "Pre-fill from documents" }).click();
    const form = page.getByTestId("dossier-scope-form");
    await expect(form.getByLabel("Basic UDI-DI(s) in scope")).toHaveValue("TEST-BUDI-NDX-CTNG-01", { timeout: 30_000 });
    await expect(form.getByLabel("Manufacturer name")).toHaveValue("Neckar Diagnostics GmbH");
    await expect(form.getByLabel("Notified body number")).toHaveValue("9999");
    await expect(form.getByLabel("Trade name")).toHaveValue("NeckarAmp CT/NG Real-Time PCR Kit");
    await expect(form).toContainText("Also seen: TEST-BUDI-NDX-CTNG-O1 in 11_ND-SSP-801_SSP.docx");
    await expect(form).toContainText("Also seen: NeckarAmp CT/NG PCR Assay");
    await expect(page.getByTestId("dossier-variants").locator("input").first()).toHaveValue("NDX-CTNG-96");

    await page.getByRole("button", { name: "Confirm scope" }).click();
    await expect(page.getByTestId("dossier-scope-status")).toContainText("Confirmed", { timeout: 15_000 });
  });

  test("keeps dossier holder reports out of the reports list", async ({ page }) => {
    dossierId = await createDossierViaUi(page, uniqueDossierName("Holder check"));
    const response = await page.request.get("/api/reports");
    expect(response.ok()).toBeTruthy();
    const body = (await response.json()) as { reports?: { documentNo: string }[] };
    const docNos = (body.reports ?? []).map((r) => r.documentNo);
    expect(docNos.some((no) => no.startsWith("__dossier_ingest__"))).toBe(false);
  });
});
