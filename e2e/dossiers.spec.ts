import fs from "node:fs";
import path from "node:path";
import PizZip from "pizzip";
import { expect, test, type Page } from "@playwright/test";
import { loginAsEngineer } from "./helpers/auth";
import { E2E_SIGNING_PASSWORD } from "./helpers/signing";
import { expandPrimaryNav, primaryNav } from "./helpers/workspace";
import { TOY_DOSSIER_SPEC } from "@/lib/dossier/__fixtures__/toy-dossier/spec";
import { US_MOCK_SPEC } from "@/lib/dossier/__fixtures__/mock-us/spec";
import { MDR_MOCK_SPEC } from "@/lib/dossier/__fixtures__/mock-mdr/spec";
import { renderMockDocx, type MockSpec } from "@/lib/dossier/eval/mock-spec";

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
function buildMockDossierZip(
  options: { versions?: ("v1" | "v2")[]; extras?: boolean } = {}
): Buffer {
  const { versions = ["v1", "v2"], extras = true } = options;
  const zip = new PizZip();
  for (const version of versions) {
    for (const name of fs.readdirSync(path.join(MOCK_DIR, version))) {
      zip.file(`${version}/${name}`, fs.readFileSync(path.join(MOCK_DIR, version, name)));
    }
  }
  if (extras) {
    zip.file(
      "copies/00_ND-TD-000_Document_index.docx",
      fs.readFileSync(path.join(MOCK_DIR, "v1/00_ND-TD-000_Document_index.docx"))
    );
    zip.file("scripts/gen_docs.py", "print('synthetic generator')\n");
    zip.file("__MACOSX/v1/._00_ND-TD-000_Document_index.docx", "junk");
  }
  return zip.generate({ type: "nodebuffer", compression: "DEFLATE" });
}

async function saveScopeViaApi(page: Page, dossierId: string, deviceClass: "B" | "C") {
  const response = await page.request.put(`/api/dossiers/${dossierId}/scope`, {
    data: {
      confirm: true,
      scope: {
        manufacturerName: "Neckar Diagnostics GmbH",
        tradeName: "NeckarAmp CT/NG Real-Time PCR Kit",
        basicUdiDis: ["TEST-BUDI-NDX-CTNG-01"],
        deviceClass,
        classificationRule: "Annex VIII, Rule 3(a)",
        nbNumber: "9999",
      },
    },
  });
  expect(response.ok(), await response.text()).toBeTruthy();
}

/** A generated mock (plan 2, P6) as the zip a customer would upload. */
function buildSpecZip(spec: MockSpec): Buffer {
  const zip = new PizZip();
  for (const doc of spec.documents) zip.file(`${spec.name}/${doc.file}`, renderMockDocx(doc));
  return zip.generate({ type: "nodebuffer", compression: "DEFLATE" });
}

/** Scope, upload and S1 for a generated mock; returns the dossier id. */
async function freezeSpecDossier(page: Page, spec: MockSpec, name: string): Promise<string> {
  const id = await createDossierViaUi(page, name);
  const scope = await page.request.put(`/api/dossiers/${id}/scope`, { data: { confirm: true, scope: spec.scope } });
  expect(scope.ok(), await scope.text()).toBeTruthy();
  await dossierTab(page, "Documents").click();
  await page.getByTestId("dossier-file-input").setInputFiles({ name: `${spec.name}.zip`, mimeType: "application/zip", buffer: buildSpecZip(spec) });
  await expect(page.getByTestId("dossier-register")).toContainText(spec.documents.at(-1)!.docNumber, { timeout: 90_000 });
  const s1 = await page.request.post(`/api/dossiers/${id}/snapshots`, { data: { label: "Generated mock" }, timeout: 120_000 });
  expect(s1.ok(), await s1.text()).toBeTruthy();
  await dossierTab(page, "Findings").click();
  await expect(page.getByTestId("snapshot-banner")).toContainText("S1", { timeout: 30_000 });
  return id;
}

function dossierTab(page: Page, name: string) {
  return page.getByRole("navigation", { name: "Dossier sections" }).getByRole("link", { name, exact: true });
}

async function createDossierViaUi(page: Page, name: string): Promise<string> {
  await page.goto("/dossiers");
  await page.getByTestId("new-dossier").click();
  await page.getByLabel("Dossier name").fill(name);
  await page.getByRole("button", { name: "Create dossier" }).click();
  await expect(page).toHaveURL(/\/dossiers\/[^/]+$/, { timeout: 30_000 });
  const match = /\/dossiers\/([^/]+)$/.exec(page.url());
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

    const steps = page.getByTestId("dossier-onboarding-steps");
    await expect(steps).toContainText("1. Upload the technical documentation");
    await expect(steps).toContainText("2. Confirm the scope");

    const renamed = `${name} (renamed)`;
    await page.getByRole("button", { name: "Rename dossier" }).click();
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
    await dossierTab(page, "Documents").click();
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
    await dossierTab(page, "Overview").click();
    await expect(page.getByTestId("dossier-onboarding-steps")).toContainText("18 files uploaded, 1 could not be read");
  });

  test("scope form: scrolling the fields does not cover them with the confirm bar", async ({ page }) => {
    dossierId = await createDossierViaUi(page, uniqueDossierName("Scope scroll"));
    await dossierTab(page, "Scope").click();

    const scroller = page.getByTestId("dossier-scope-scroll");
    const footer = page.getByTestId("dossier-scope-footer");
    await expect(footer).toBeVisible();

    await scroller.evaluate((el) => {
      el.scrollTop = el.scrollHeight;
    });

    await expect(page.getByRole("heading", { level: 2, name: "Device scope" })).not.toBeInViewport();
    await expect(footer).toBeInViewport();

    const purpose = page.getByText("Dossier purpose", { exact: true });
    await expect(purpose).toBeInViewport();
    const purposeBox = await purpose.boundingBox();
    const footerBox = await footer.boundingBox();
    expect(purposeBox).toBeTruthy();
    expect(footerBox).toBeTruthy();
    expect(purposeBox!.y + purposeBox!.height).toBeLessThanOrEqual(footerBox!.y + 1);
  });

  test("scope form: class drives slots, confirm needs identity fields", async ({ page }) => {
    dossierId = await createDossierViaUi(page, uniqueDossierName("Scope"));
    await dossierTab(page, "Scope").click();
    const slots = page.getByTestId("dossier-applicable-slots");
    const form = page.getByTestId("dossier-scope-form");

    await page.getByRole("radio", { name: "C", exact: true }).click();
    await expect(slots.locator('[data-slot="ssp"]')).toBeVisible();
    await expect(slots.locator('[data-slot="pms_report_psur"]')).toContainText("PSUR");
    await page.getByRole("radio", { name: "B", exact: true }).click();
    await expect(slots.locator('[data-slot="ssp"]')).toHaveCount(0);
    await expect(slots.locator('[data-slot="pms_report_psur"]')).toContainText("PMS report");
    await page.getByRole("radio", { name: "C", exact: true }).click();

    // Confirming with required fields empty is refused and names them.
    const confirm = page.getByRole("button", { name: "Confirm scope" });
    await confirm.click();
    await expect(page.getByTestId("dossier-scope-missing")).toContainText("Manufacturer, Basic UDI-DI");
    // Missing-field feedback lives in the footer. A toast here covers Confirm (bottom-right).
    await expect(page.locator("[data-sonner-toast]")).toHaveCount(0);
    await expect(form.locator('[data-missing="true"]')).toHaveCount(4);
    await expect(page.getByTestId("dossier-scope-status")).toContainText("Not confirmed");

    await form.getByLabel("Manufacturer name").fill("Neckar Diagnostics GmbH");
    await form.getByLabel("Basic UDI-DI(s) in scope").fill("TEST-BUDI-NDX-CTNG-01");
    await form.getByLabel("Classification rule").fill("Annex VIII, Rule 3(a)");
    await form.getByLabel("Notified body number").fill("9999");
    await expect(form.locator('[data-missing="true"]')).toHaveCount(0);
    await confirm.click();

    // No files yet: confirming moves on to the upload step.
    await expect(page).toHaveURL(/\/documents$/, { timeout: 30_000 });
    await expect(page.getByTestId("dossier-name").locator("..")).toContainText("Class C");
    await dossierTab(page, "Scope").click();
    const scoped = page.locator(`form[data-testid="dossier-scope-form"][data-hydrated="true"]`);
    await expect(scoped).toHaveCount(1);
    await expect(scoped.getByTestId("dossier-scope-status")).toContainText("Confirmed");

    // An edit typed while the confirm is in flight is not confirmed: the badge must agree with the server.
    await scoped.getByLabel("Notified body name").fill("TÜV");
    await scoped.getByRole("button", { name: "Confirm scope" }).click();
    await scoped.getByLabel("Notified body name").pressSequentially(" SÜD");
    await expect(page).toHaveURL(/\/scope/);
    await expect(scoped.getByTestId("dossier-scope-status")).toContainText("Not confirmed");
    await expect(async () => {
      const body = (await (await page.request.get(`/api/dossiers/${dossierId}/scope`)).json()) as { scope: { nbName: string } };
      expect(body.scope.nbName).toContain("SÜD");
    }).toPass({ timeout: 15_000 });
    await page.reload();
    // During a reload the server-rendered form and the hydrated one can both be in the
    // page for a moment: read from the hydrated one only.
    const reloaded = page.locator(`form[data-testid="dossier-scope-form"][data-hydrated="true"]`);
    await expect(reloaded).toHaveCount(1, { timeout: 30_000 });
    await expect(reloaded.getByTestId("dossier-scope-status")).toContainText("Not confirmed");
  });

  test("scope form: the US market opens the FDA fields; values persist; EU-only sections hide", async ({ page }) => {
    dossierId = await createDossierViaUi(page, uniqueDossierName("US scope"));
    await dossierTab(page, "Scope").click();
    const form = page.getByTestId("dossier-scope-form");
    await expect(form.getByTestId("dossier-scope-us")).toHaveCount(0);

    await form.getByLabel("US (FDA: 510(k), De Novo, PMA)").check();
    await form.getByLabel("EU (IVDR)").uncheck();
    const us = form.getByTestId("dossier-scope-us");
    await expect(us).toBeVisible();
    await expect(form.getByText("EU classification (IVDR)")).toHaveCount(0);

    await page.getByRole("button", { name: "Confirm scope" }).click();
    await expect(page.getByTestId("dossier-scope-missing")).toContainText("FDA class, FDA pathway, Product code, Regulation number");

    await form.getByLabel("Manufacturer name").fill("Neckar Diagnostics GmbH");
    await form.getByLabel("Trade name").fill("NeckarAmp CT/NG Real-Time PCR Kit");
    await us.getByRole("radio", { name: "II", exact: true }).click();
    await us.getByLabel("Pathway").click();
    await page.getByRole("option", { name: "510(k) premarket notification" }).click();
    await us.getByLabel("Product code").fill("mkz");
    await expect(us.getByLabel("Product code")).toHaveValue("MKZ");
    await us.getByLabel("Regulation number").fill("21 CFR 866.3390");
    await expect(page.getByTestId("dossier-scope-missing")).toContainText("Predicate device");
    await us.getByLabel("Predicate 510(k) number").fill("k201234");
    await expect(page.getByTestId("dossier-scope-save-status")).toContainText("Draft saved", { timeout: 15_000 });

    await page.reload();
    // During a reload the server-rendered form and the hydrated one can both be in the
    // page for a moment: read from the hydrated one only.
    const reloaded = page.locator(`form[data-testid="dossier-scope-form"][data-hydrated="true"]`);
    await expect(reloaded).toHaveCount(1, { timeout: 30_000 });
    const usReloaded = reloaded.getByTestId("dossier-scope-us");
    await expect(usReloaded.getByLabel("Product code")).toHaveValue("MKZ");
    await expect(usReloaded.getByLabel("Regulation number")).toHaveValue("866.3390");
    await expect(usReloaded.getByLabel("Predicate 510(k) number")).toHaveValue("K201234");
    await page.getByRole("button", { name: "Confirm scope" }).click();
    await expect(page).toHaveURL(/\/documents$/, { timeout: 30_000 });

    // Unticking the US keeps the typed values for when it is ticked again.
    await dossierTab(page, "Scope").click();
    await form.getByLabel("EU (IVDR)").check();
    await form.getByLabel("US (FDA: 510(k), De Novo, PMA)").uncheck();
    await expect(us).toHaveCount(0);
    await form.getByLabel("US (FDA: 510(k), De Novo, PMA)").check();
    await expect(us.getByLabel("Product code")).toHaveValue("MKZ");
  });

  test("scope drafts autosave, including when the user leaves right after typing", async ({ page }) => {
    dossierId = await createDossierViaUi(page, uniqueDossierName("Autosave"));
    await dossierTab(page, "Scope").click();
    const form = page.getByTestId("dossier-scope-form");

    await form.getByLabel("Manufacturer name").fill("Neckar Diagnostics GmbH");
    await expect(page.getByTestId("dossier-scope-save-status")).toContainText("Draft saved", { timeout: 15_000 });
    await page.reload();
    // The server-rendered value shows before hydration and typing before then is lost;
    // both forms can be in the page for a moment, so use the hydrated one.
    const reloaded = page.locator(`form[data-testid="dossier-scope-form"][data-hydrated="true"]`);
    await expect(reloaded).toHaveCount(1, { timeout: 30_000 });
    await expect(reloaded.getByLabel("Manufacturer name")).toHaveValue("Neckar Diagnostics GmbH");

    // Leave before the 1.5 s debounce fires: the keepalive save still lands.
    await reloaded.getByLabel("Trade name").fill("NeckarAmp CT/NG");
    await page.goto("/dossiers");
    await expect(async () => {
      const response = await page.request.get(`/api/dossiers/${dossierId}/scope`);
      const body = (await response.json()) as { scope: { tradeName: string } };
      expect(body.scope.tradeName).toBe("NeckarAmp CT/NG");
    }).toPass({ timeout: 15_000 });
  });

  test("scope pre-fill from uploaded documents shows sources and conflicts", async ({ page }) => {
    dossierId = await createDossierViaUi(page, uniqueDossierName("Prefill"));
    await dossierTab(page, "Documents").click();
    await page.getByTestId("dossier-file-input").setInputFiles({
      name: "mock-dossier.zip",
      mimeType: "application/zip",
      buffer: buildMockDossierZip(),
    });
    await expect(page.getByTestId("dossier-file-counts")).toContainText("17 read", { timeout: 90_000 });

    await dossierTab(page, "Scope").click();
    const form = page.getByTestId("dossier-scope-form");
    // A value someone already typed is never overwritten; the document's value is offered.
    await form.getByLabel("Trade name").fill("B8 changed again");
    await page.getByRole("button", { name: "Pre-fill from documents" }).click();
    await expect(form.getByLabel("Basic UDI-DI(s) in scope")).toHaveValue("TEST-BUDI-NDX-CTNG-01", { timeout: 30_000 });
    await expect(form.getByLabel("Manufacturer name")).toHaveValue("Neckar Diagnostics GmbH");
    await expect(form.getByLabel("Notified body number")).toHaveValue("9999");
    await expect(form.getByLabel("Trade name")).toHaveValue("B8 changed again");
    const differs = form.getByTestId("dossier-scope-differs");
    await expect(differs).toHaveCount(1);
    await expect(differs).toContainText("NeckarAmp CT/NG Real-Time PCR Kit");
    await differs.getByRole("button", { name: "Use this" }).click();
    await expect(form.getByLabel("Trade name")).toHaveValue("NeckarAmp CT/NG Real-Time PCR Kit");
    await expect(differs).toHaveCount(0);
    // Only current revisions vote: v2 fixed the SSP's letter-O typo, and superseded v1 files are never cited.
    await expect(form).toContainText("Also seen: NeckarAmp CT/NG PCR Assay in 12_ND-QA-901_EU_DoC_draft_v2.docx");
    await expect(form).not.toContainText("CTNG-O1");
    await expect(form).not.toContainText("12_ND-QA-901_EU_DoC_draft.docx");
    await expect(page.getByTestId("dossier-variants").locator("input").first()).toHaveValue("NDX-CTNG-96");

    // Confirm straight after an edit (a draft save still pending): the confirmation sticks.
    await form.getByLabel("SRN").fill("DE-MF-000012345");
    await page.getByRole("button", { name: "Confirm scope" }).click();
    await expect(page.getByTestId("dossier-scope-status")).toContainText("Confirmed", { timeout: 15_000 });
    await page.waitForTimeout(2_500);
    await page.reload();
    await expect(page.getByTestId("dossier-scope-status")).toContainText("Confirmed");
    await expect(page.getByTestId("dossier-scope-form").getByLabel("SRN")).toHaveValue("DE-MF-000012345");
  });

  test("confirmation queue: v1 sorted into slots, revision conflict, N/A needs a reason", async ({ page }) => {
    dossierId = await createDossierViaUi(page, uniqueDossierName("Queue"));
    await saveScopeViaApi(page, dossierId, "C");
    await dossierTab(page, "Documents").click();
    await page.getByTestId("dossier-file-input").setInputFiles({
      name: "v1.zip",
      mimeType: "application/zip",
      buffer: buildMockDossierZip({ versions: ["v1"], extras: false }),
    });
    await expect(page.getByTestId("dossier-register")).toContainText("ND-LB-201", { timeout: 90_000 });
    await expect(page.getByTestId("dossier-register")).toContainText("Instructions for use");

    await dossierTab(page, "Confirmation queue").click();
    const summary = page.getByTestId("queue-summary");
    await expect(summary).toContainText("13 files", { timeout: 30_000 });
    await expect(summary).toContainText("1 conflict");
    const conflict = page.getByTestId("queue-conflict");
    await expect(conflict).toHaveAttribute("data-kind", "revision_conflict");
    await expect(conflict).toContainText("File revision C; index ND-TD-000 rev 3 lists rev D (2026-09-15).");

    // One coverage segment per slot; clicking one brings its row into view.
    await expect(page.getByTestId("queue-coverage").getByRole("button")).toHaveCount(25);
    await page.getByRole("button", { name: /PSUR[^:]*: Missing\. Show in table/ }).click();
    await expect(page.locator('[data-testid="queue-slot"][data-slot="pms_report_psur"]')).toBeInViewport();

    // The IFU waits for a person because of the conflict; everything else was sorted.
    const ifu = page.locator('[data-testid="queue-file"][data-file="07_ND-LB-201_Instructions_for_use.docx"]');
    await expect(ifu).toContainText("Instructions for use");
    await ifu.getByRole("button", { name: "Confirm" }).click();
    await expect(page.locator('[data-testid="queue-slot"][data-slot="ifu"]')).toHaveAttribute("data-state", "present");

    // Device description fills several slots by section.
    // The section column is editable; editing it confirms the assignment.
    const udi = page.locator('[data-testid="queue-slot"][data-slot="udi_register"]');
    const udiSection = udi.getByLabel(/^Section of /);
    await expect(udiSection).toHaveValue(/Variants and UDI-DIs/);
    await udiSection.fill("5 Variants and UDI-DIs");
    await udiSection.press("Enter");
    await expect(udi.locator('[data-testid="queue-file"]')).toHaveAttribute("data-assignment-state", "confirmed");

    // One document dropdown per slot: picking a file fills a missing slot (state follows)
    // and puts the cursor in its section box; "Missing" takes it out again.
    const certificate = page.locator('[data-testid="queue-slot"][data-slot="nb_certificate"]');
    await expect(certificate).toHaveAttribute("data-state", "missing");
    await certificate.getByRole("combobox", { name: /^Document for / }).click();
    await page.getByRole("option", { name: /^12_ND-QA-901_EU_DoC_draft\.docx/ }).click();
    await expect(certificate).toHaveAttribute("data-state", "present");
    await expect(certificate.getByLabel(/^Section of /)).toBeFocused();
    await certificate.getByRole("combobox", { name: /^Document for / }).click();
    await page.getByRole("option", { name: /^Missing/ }).click();
    await expect(certificate).toHaveAttribute("data-state", "missing");

    // "Not applicable" in the same dropdown needs a reason typed in the reason column.
    const psur = page.locator('[data-testid="queue-slot"][data-slot="pms_report_psur"]');
    await expect(psur).toHaveAttribute("data-state", "missing");
    await expect(psur).toContainText("PSUR");
    await psur.getByRole("combobox", { name: /^Document for / }).click();
    await page.getByRole("option", { name: /^Not applicable/ }).click();
    const reason = psur.getByLabel("Reason it is not applicable");
    await reason.fill("no");
    await reason.press("Enter");
    await expect(page.getByText("Give a reason")).toBeVisible();
    await reason.fill("First PSUR due one year after certification");
    await reason.press("Enter");
    await expect(psur).toHaveAttribute("data-state", "not_applicable");
    await expect(psur.getByLabel("Reason it is not applicable")).toHaveValue("First PSUR due one year after certification");

    // Unclassified files are listed below the table (none in the v1 mock).
    await expect(page.getByTestId("queue-unclassified-section")).toHaveCount(0);

    await page.getByRole("button", { name: "Keep this file and flag it" }).click();
    await expect(summary).toContainText("0 conflicts");
    await page.getByTestId("queue-confirm-all").click();
    await expect(summary).toContainText("0 to confirm");

    // Class B: PMS report replaces PSUR and the SSP slot drops out.
    await saveScopeViaApi(page, dossierId, "B");
    await page.reload();
    // The SSP file stays visible (so it can be moved), on a "Not required" row.
    await expect(page.locator('[data-testid="queue-slot"][data-slot="ssp"]')).toHaveAttribute("data-state", "not_required");
    await expect(page.locator('[data-testid="queue-slot"][data-slot="pms_report_psur"]')).toContainText("PMS report");
  });

  test("v1 + v2 together: newer revisions become current, v1 copies are history", async ({ page }) => {
    dossierId = await createDossierViaUi(page, uniqueDossierName("Versions"));
    await saveScopeViaApi(page, dossierId, "C");
    await dossierTab(page, "Documents").click();
    await page.getByTestId("dossier-file-input").setInputFiles({
      name: "mock-dossier.zip",
      mimeType: "application/zip",
      buffer: buildMockDossierZip(),
    });
    await expect(page.getByTestId("dossier-register")).toContainText("ND-QA-901", { timeout: 90_000 });
    await dossierTab(page, "Confirmation queue").click();
    await expect(page.getByTestId("queue-summary")).toContainText("0 conflicts", { timeout: 30_000 });
    const history = page.getByTestId("queue-history");
    await expect(history).toContainText("Superseded versions (4)");
    await expect(history).toContainText("ND-LB-201 rev C");
    await expect(history).toContainText("ND-QA-901 rev 0.3");
  });

  test("generated toy dossier: sorts into slots and both planted issues are found", async ({ page }) => {
    test.setTimeout(180_000);
    dossierId = await freezeSpecDossier(page, TOY_DOSSIER_SPEC, uniqueDossierName("Toy"));
    const cards = page.getByTestId("finding-card");
    await expect(cards.filter({ hasText: "TX-LB-202 shows storage 2 °C to 30 °C" })).toHaveCount(1);
    await expect(cards.filter({ hasText: "TX-LB-201 claims near-patient testing" })).toHaveCount(1);
    // One market: no market tag.
    await expect(page.getByTestId("finding-market")).toHaveCount(0);
  });

  test("US mock 510(k): US checks find the planted issues and cite 21 CFR", async ({ page }) => {
    test.setTimeout(180_000);
    dossierId = await freezeSpecDossier(page, US_MOCK_SPEC, uniqueDossierName("US"));
    const cards = page.getByTestId("finding-card");
    const predicate = cards.filter({ hasText: "ND-US-004 names predicate K210234; the scope gives K201234" });
    await expect(predicate).toHaveCount(1);
    await expect(predicate.getByTestId("requirement-framework")).toHaveText("FDA");
    await expect(predicate.getByRole("link", { name: /807\.92\(a\)\(3\)/ })).toHaveAttribute("href", /ecfr\.gov/);
    await expect(cards.filter({ hasText: "ND-US-001 gives product code MZK" })).toHaveCount(1);
    await expect(cards.filter({ hasText: 'ND-US-202 has no "Rx only" statement' })).toHaveCount(1);
    await expect(cards.filter({ hasText: "ND-US-201 has no expected values section" })).toHaveCount(1);
    // IVDR-only checks are not part of a US-only dossier.
    await expect(page.getByText("Basic UDI-DI identical everywhere")).toHaveCount(0);
    await expect(page.getByTestId("finding-market")).toHaveCount(0);

    // Overview: the eSTAR view, sections with gaps first.
    await dossierTab(page, "Overview").click();
    const estar = page.getByTestId("readiness-us");
    await expect(estar).toContainText("Predicates and substantial equivalence");
    await expect(estar.locator("li").first()).toHaveAttribute("data-status", "gaps");
    await expect(page.getByTestId("readiness-eu")).toHaveCount(0);
  });

  test("EU + US: findings that apply to one market are tagged and can be filtered", async ({ page }) => {
    test.setTimeout(180_000);
    const both: typeof US_MOCK_SPEC = {
      ...US_MOCK_SPEC,
      scope: { ...US_MOCK_SPEC.scope, marketsEu: true, basicUdiDis: ["TEST-BUDI-NDX-CTNG-01"], deviceClass: "C", classificationRule: "Annex VIII, Rule 3(a)", nbNumber: "9999" },
    };
    dossierId = await freezeSpecDossier(page, both, uniqueDossierName("EU+US"));
    const cards = page.getByTestId("finding-card");
    const usOnly = cards.filter({ hasText: "ND-US-004 names predicate K210234" });
    await expect(usOnly.getByTestId("finding-market")).toHaveText("US only");
    const euOnly = cards.filter({ hasText: "EU declaration of conformity: no document" });
    await expect(euOnly.getByTestId("finding-market")).toHaveText("EU only");
    // A shared check citing both catalogues carries no tag.
    const storage = cards.filter({ hasText: "ND-US-202 shows storage 2 °C to 25 °C" });
    await expect(storage.getByTestId("finding-market")).toHaveCount(0);
    await expect(storage.getByTestId("requirement-framework")).toHaveText(["IVDR", "FDA"]);

    const filter = page.getByTestId("market-filter");
    await filter.getByRole("button", { name: "US", exact: true }).click();
    await expect(euOnly).toHaveCount(0);
    await expect(usOnly).toHaveCount(1);
    await expect(storage).toHaveCount(1);
    await filter.getByRole("button", { name: "EU", exact: true }).click();
    await expect(usOnly).toHaveCount(0);
    await expect(euOnly).toHaveCount(1);
  });

  test("scope form: device type switches the classes and the slots to MDR", async ({ page }) => {
    dossierId = await createDossierViaUi(page, uniqueDossierName("MDR scope"));
    await dossierTab(page, "Scope").click();
    const slots = page.getByTestId("dossier-applicable-slots");
    const classes = page.getByRole("radiogroup", { name: "Class" });
    await expect(classes.getByRole("radio", { name: "C", exact: true })).toBeVisible();
    await page.getByTestId("dossier-scope-product").getByRole("radio", { name: "Medical device (MDR)" }).click();
    await expect(classes.getByRole("radio", { name: "IIb", exact: true })).toBeVisible();
    await expect(classes.getByRole("radio", { name: "C", exact: true })).toHaveCount(0);
    await classes.getByRole("radio", { name: "III", exact: true }).click();
    await expect(slots.locator('[data-slot="sscp"]')).toBeVisible();
    await expect(slots.locator('[data-slot="cer"]')).toBeVisible();
    await expect(slots.locator('[data-slot="ssp"]')).toHaveCount(0);
    await expect(slots.locator('[data-slot="per"]')).toHaveCount(0);
    // The choice persists.
    await expect(page.getByTestId("dossier-scope-save-status")).toContainText("Draft saved", { timeout: 15_000 });
    await page.reload();
    await expect(page.getByTestId("dossier-scope-product").getByRole("radio", { name: "Medical device (MDR)" })).toHaveAttribute("aria-checked", "true");
  });

  test("MDR mock: MDR checks find the planted issues and cite the MDR", async ({ page }) => {
    test.setTimeout(180_000);
    dossierId = await freezeSpecDossier(page, MDR_MOCK_SPEC, uniqueDossierName("MDR"));
    const cards = page.getByTestId("finding-card");
    const sterile = cards.filter({ hasText: "ND-MD-202 gives the sterilisation method as ethylene oxide" });
    await expect(sterile).toHaveCount(1);
    await expect(sterile.getByTestId("requirement-framework").first()).toHaveText("MDR");
    await expect(sterile.getByRole("link", { name: /23\.2\(l\)/ }).first()).toHaveAttribute("href", /eur-lex/);
    await expect(cards.filter({ hasText: "The CER does not cover VF-1410" })).toHaveCount(1);
    await expect(cards.filter({ hasText: "tantalum is a body-contacting material" })).toHaveCount(1);
    await expect(cards.filter({ hasText: "manufacturer website" })).toHaveCount(1);
    // IVD-only checks are not part of an MDR dossier.
    await expect(page.getByText("Intended purpose elements agree")).toHaveCount(0);
    await expect(page.getByTestId("requirement-framework").filter({ hasText: "IVDR" })).toHaveCount(0);
  });

  test("checks: freeze a snapshot, read cited findings, review them; decisions carry to the next snapshot", async ({ page }) => {
    test.setTimeout(180_000);
    dossierId = await createDossierViaUi(page, uniqueDossierName("Checks"));
    // Checks run on a confirmed scope only.
    await dossierTab(page, "Findings").click();
    await expect(page.getByTestId("checks-need-scope")).toBeVisible();
    await expect(page.getByTestId("run-checks")).toBeDisabled();
    await saveScopeViaApi(page, dossierId, "C");
    await dossierTab(page, "Documents").click();
    await page.getByTestId("dossier-file-input").setInputFiles({
      name: "v1.zip",
      mimeType: "application/zip",
      buffer: buildMockDossierZip({ versions: ["v1"], extras: false }),
    });
    await expect(page.getByTestId("dossier-register")).toContainText("ND-LB-201", { timeout: 90_000 });

    await dossierTab(page, "Findings").click();
    await expect(page.getByTestId("snapshot-banner")).toContainText("No checks run yet");
    await page.getByLabel("Snapshot label").fill("First gap review");
    await page.getByTestId("run-checks").click();
    await expect(page.getByTestId("snapshot-banner")).toContainText("S1 · First gap review", { timeout: 120_000 });
    await page.setViewportSize({ width: 1440, height: 1000 });
    await page.screenshot({ path: process.env.DOSSIER_SCREENSHOT ?? "test-results/dossier-findings.png" });
    await expect(page.getByTestId("snapshot-versions")).toContainText("catalogue ivdr-v1");

    // C-14: the IFU file is rev C while the index lists rev D, both passages quoted.
    const revision = page.getByTestId("finding-card").filter({ hasText: "ND-LB-201: the uploaded file is rev C; the index lists rev D" });
    await expect(revision).toHaveCount(1);
    await expect(revision.locator('[data-testid="finding-citation"][data-role="deviation"]')).toContainText("Rev. C");
    await expect(revision.locator('[data-testid="finding-citation"][data-role="reference"]')).toContainText("ND-TD-000");
    await revision.getByRole("button", { name: "Confirm" }).click();
    await page.getByRole("button", { name: /^Reviewed/ }).click();
    await expect(page.getByTestId("finding-card").filter({ hasText: "ND-LB-201: the uploaded file is rev C" }).getByTestId("finding-state")).toHaveText("Confirmed");
    await page.getByRole("button", { name: /^To review/ }).click();

    // C-13: N/A with no justification; rejecting needs a reason.
    const naRow = page.getByTestId("finding-card").filter({ hasText: "GSPR 15 is marked N/A with no justification" });
    await naRow.getByRole("button", { name: "Reject" }).click();
    await expect(page.getByRole("button", { name: "Reject finding" })).toBeDisabled();
    await page.getByLabel("Why it is wrong").fill("Row 15 is covered by the sterility statement in 20.3");
    await page.getByRole("button", { name: "Reject finding" }).click();
    await expect(naRow).toHaveCount(0);

    // Accepting a risk needs a named person and a reason.
    const section = page.getByTestId("finding-card").filter({ hasText: "§10, which does not exist" });
    await section.getByRole("button", { name: "Accept risk" }).click();
    await page.getByLabel("Accepted by").fill("M. Muster, Head of QA/RA");
    await page.getByLabel("Reason").fill("Fixed in the next GSPR revision");
    await page.getByRole("button", { name: "Accept risk" }).last().click();
    await expect(section).toHaveCount(0);

    // AI-assisted (replayed recording): the SSP's CT LoD of 5 IFU/mL against the APR's 10.0 IFU/mL.
    const lod = page.getByTestId("finding-card").filter({ hasText: "ND-SSP-801 states CT limit of detection 5 IFU/mL" });
    await expect(lod).toContainText("AI-assisted");
    await expect(lod.locator('[data-testid="finding-citation"][data-role="reference"]').first()).toContainText("10.0 IFU/mL");

    // Needs-expert judgement (C-09): the spermicide warning the risk file assigns to IFU §8 is missing there.
    const riskControl = page.getByTestId("finding-card").filter({ hasText: "RC-02 is to be implemented" });
    await expect(riskControl.first()).toContainText("Needs expert review");

    // Per-check list: no single score, counts per check.
    await expect(page.getByTestId("findings-checks").locator('[data-check="C-14"]')).toBeVisible();

    // S2 on the same files: the same findings, with the review decisions carried over.
    await page.getByTestId("run-checks").click();
    // No label: named "S2", not "S2 · S2".
    await expect(page.getByTestId("snapshot-name")).toHaveText("S2", { timeout: 120_000 });
    await page.getByRole("button", { name: /^Reviewed/ }).click();
    await expect(page.getByTestId("finding-card").filter({ hasText: "GSPR 15 is marked N/A" }).getByTestId("finding-review")).toContainText(
      "Row 15 is covered"
    );
    await expect(page.getByTestId("finding-card").filter({ hasText: "§10, which does not exist" }).getByTestId("finding-review")).toContainText(
      "M. Muster, Head of QA/RA"
    );

    // Absence findings quote what the section says, not just its heading.
    await page.getByRole("button", { name: /^All \(/ }).click();
    const rectal = page.getByTestId("finding-card").filter({ hasText: "The IFU claims rectal swabs" });
    await expect(rectal.locator('[data-excerpt="true"]').first()).toContainText("First-void urine");

    // Earlier snapshots stay readable, as a read-only record.
    await page.getByTestId("snapshot-picker").click();
    await page.getByRole("option", { name: /S1 · First gap review/ }).click();
    await expect(page.getByTestId("snapshot-name")).toHaveText("S1 · First gap review");
    await expect(page).toHaveURL(/snapshot=/);
    await expect(page.getByTestId("snapshot-earlier")).toBeVisible();
    await expect(page.getByTestId("finding-card").first().getByRole("button", { name: "Confirm" })).toHaveCount(0);
    await page.getByTestId("snapshot-earlier").getByRole("button", { name: "Open S2" }).click();
    await expect(page.getByTestId("snapshot-name")).toHaveText("S2");
    await expect(page.getByTestId("snapshot-earlier")).toHaveCount(0);
  });

  test("re-upload: v2 attaches as new revisions; S2 verifies closures, keeps open issues, flags new ones", async ({ page }) => {
    test.setTimeout(240_000);
    dossierId = await createDossierViaUi(page, uniqueDossierName("Re-upload"));
    await saveScopeViaApi(page, dossierId, "C");
    await dossierTab(page, "Documents").click();
    await page.getByTestId("dossier-file-input").setInputFiles({
      name: "v1.zip",
      mimeType: "application/zip",
      buffer: buildMockDossierZip({ versions: ["v1"], extras: false }),
    });
    await expect(page.getByTestId("dossier-register")).toContainText("ND-LB-201", { timeout: 90_000 });
    const s1 = await page.request.post(`/api/dossiers/${dossierId}/snapshots`, { data: { label: "Before fixes" }, timeout: 120_000 });
    expect(s1.ok(), await s1.text()).toBeTruthy();

    await dossierTab(page, "Snapshots").click();
    await expect(page.getByText("One snapshot so far")).toBeVisible();

    // The four revised files go into the same dossier, later.
    await dossierTab(page, "Documents").click();
    await page.getByTestId("dossier-file-input").setInputFiles({
      name: "v2.zip",
      mimeType: "application/zip",
      buffer: buildMockDossierZip({ versions: ["v2"], extras: false }),
    });
    await expect(page.getByTestId("dossier-register")).toContainText("ND-LB-201", { timeout: 90_000 });
    await expect(page.getByTestId("dossier-file-counts")).toContainText("17 read", { timeout: 90_000 });
    // Both tabs say the findings predate the new revisions.
    await expect(page.getByTestId("documents-changed-since")).toContainText("ND-LB-201 rev C → rev E", { timeout: 30_000 });

    await dossierTab(page, "Findings").click();
    await expect(page.getByTestId("snapshot-stale")).toContainText("changed since S1 · Before fixes");
    await expect(page.getByTestId("change-summary")).toHaveCount(0);
    await page.getByTestId("run-checks").click();
    await expect(page.getByTestId("snapshot-name")).toHaveText("S2", { timeout: 120_000 });
    await expect(page.getByTestId("snapshot-stale")).toHaveCount(0);
    // What the run changed, on the Findings tab itself.
    const summary = page.getByTestId("change-summary");
    await expect(summary).toContainText("What changed since S1 · Before fixes");
    await expect(summary).toContainText("ND-LB-201 rev C → rev E");
    await summary.locator('[data-change="closed"]').click();
    await expect(page.getByTestId("change-closed").locator("li").filter({ hasText: "rectal swabs" })).toContainText("Closed by ND-LB-201");
    await summary.locator('[data-change="new"]').click();
    await expect(page.getByTestId("change-filter-chip")).toContainText("New since S1");
    const newCards = page.getByTestId("finding-card");
    await expect(newCards.first()).toBeVisible();
    for (const card of await newCards.all()) await expect(card.getByTestId("finding-change")).toHaveText("New");
    await page.getByTestId("change-filter-chip").click();
    await expect(page.getByTestId("change-filter-chip")).toHaveCount(0);
    await page.getByTestId("snapshot-compare").click();

    const diff = page.getByTestId("snapshot-diff");
    await expect(diff).toBeVisible();
    // They are new revisions of the same documents, not new documents.
    const documents = page.getByTestId("diff-documents");
    await expect(documents).toContainText("ND-LB-201");
    await expect(documents).toContainText("rev C → rev E");
    await expect(documents).not.toContainText("added");
    // The IFU no longer claims rectal swabs: verified, closed by the IFU revision.
    const verified = page.getByTestId("diff-verified");
    await expect(verified.locator("li").filter({ hasText: "rectal swabs" })).toContainText("Closed by ND-LB-201");
    // Still open: the DoC trade name. New: the IFU's CT LoD of 100 IFU/mL (R-01) and the GSPR citing IFU rev D.
    await page.getByTestId("diff-still-open").locator("summary").click();
    await expect(page.getByTestId("diff-still-open")).toContainText("C-03");
    await expect(page.getByTestId("diff-new")).toContainText("100 IFU/mL");
    await expect(page.getByTestId("diff-new")).toContainText("ND-LB-201 rev D");
    await expect(page.getByTestId("diff-counts").locator('[data-count="Reopened"]')).toContainText("0");
    // "What changed": a plain-language summary (rule-written here: the E2E model stub has no summary recording).
    await expect(page.getByTestId("diff-summary-headline")).toContainText("revised", { timeout: 30_000 });
    await expect(page.getByTestId("diff-summary")).toContainText("ND-LB-201");

    // P8: readiness on the overview, reports, attestation, audit trail.
    await dossierTab(page, "Overview").click();
    const readiness = page.getByTestId("dossier-readiness");
    await expect(readiness).toContainText("Annex II 2");
    await expect(readiness).toContainText("Information supplied by the manufacturer");
    await expect(page.getByTestId("dossier-attestation-status")).toContainText("Not attested yet");
    for (const [format, type] of [["pdf", "application/pdf"], ["xlsx", "spreadsheetml"]] as const) {
      const response = await page.request.get(`/api/dossiers/${dossierId}/export?format=${format}`);
      expect(response.ok(), format).toBeTruthy();
      expect(response.headers()["content-type"]).toContain(type);
      expect((await response.body()).byteLength).toBeGreaterThan(2_000);
    }

    await dossierTab(page, "Findings").click();
    await page.getByTestId("attest-open").click();
    await expect(page.getByTestId("attest-statement")).toContainText("not yet reviewed");
    await page.getByLabel("Your password").fill("wrong-password");
    await page.getByTestId("attest-submit").click();
    await expect(page.getByText("Incorrect password").or(page.getByText("cannot sign"))).toBeVisible();
    await page.getByLabel("Your password").fill(E2E_SIGNING_PASSWORD);
    await page.getByTestId("attest-submit").click();
    await expect(page.getByTestId("attestation-line")).toContainText("Attested as reviewed by");
    // A review after signing makes the attestation out of date.
    await page.getByTestId("finding-card").first().getByRole("button", { name: "Confirm" }).click();
    await expect(page.getByTestId("attestation-line")).toContainText("reviews changed since");
    await expect(page.getByTestId("attest-open")).toHaveText(/Attest again/);

    const audit = await page.request.get(`/api/dossiers/${dossierId}/audit`);
    const csv = await audit.text();
    for (const action of ["dossier_snapshot_frozen", "dossier_snapshot_attested", "dossier_report_exported", "dossier_finding_reviewed"]) {
      expect(csv, action).toContain(action);
    }

    // Matrix: requirements against documents, gaps first.
    await dossierTab(page, "Matrix").click();
    const matrix = page.getByTestId("dossier-matrix");
    await expect(matrix.locator('[data-cell="finding"]').first()).toBeVisible();
    await expect(matrix.locator("thead")).toContainText("ND-LB-201");
  });

  test("fix loop: draft a tracked-change fix for MD-011, re-upload it, S2 verifies it and nothing else changes", async ({ page }, testInfo) => {
    test.setTimeout(240_000);
    dossierId = await createDossierViaUi(page, uniqueDossierName("Fix loop"));
    await saveScopeViaApi(page, dossierId, "C");
    await dossierTab(page, "Documents").click();
    await page.getByTestId("dossier-file-input").setInputFiles({
      name: "v1.zip",
      mimeType: "application/zip",
      buffer: buildMockDossierZip({ versions: ["v1"], extras: false }),
    });
    await expect(page.getByTestId("dossier-register")).toContainText("ND-LB-201", { timeout: 90_000 });
    const s1 = await page.request.post(`/api/dossiers/${dossierId}/snapshots`, { data: { label: "" }, timeout: 120_000 });
    expect(s1.ok(), await s1.text()).toBeTruthy();

    await dossierTab(page, "Findings").click();
    const card = page.getByTestId("finding-card").filter({ hasText: "The IFU claims rectal swabs" });
    // A fix is offered only once the finding is accepted.
    await expect(card.getByTestId("patch-open")).toHaveCount(0);
    await card.getByRole("button", { name: "Confirm" }).click();
    await page.getByRole("button", { name: /^Reviewed/ }).click();
    await card.getByTestId("patch-open").click();
    const dialog = page.getByTestId("patch-dialog");
    // The reviewer picks the side: removing the claim is the check's own assumption.
    await expect(dialog.getByTestId("patch-choice")).toHaveCount(2);
    await expect(dialog.locator('[data-choice="remove_claim"] input')).toBeChecked();
    await expect(dialog.locator('[data-choice="keep_claim"]')).toContainText("it needs evidence");
    await expect(dialog.getByTestId("patch-target")).toContainText("ND-LB-201");
    await page.getByTestId("patch-draft").click();
    const preview = page.getByTestId("patch-preview");
    await expect(preview).toContainText("3 tracked changes", { timeout: 60_000 });
    await expect(preview).toContainText("AI-drafted");
    await expect(preview).toContainText("Delete table row");
    await expect(preview.locator("del").first()).toContainText("rectal");
    // Applying stages the fix on the working copy; nothing downloads yet.
    await page.getByTestId("patch-apply").click();
    await expect(dialog.getByTestId("patch-staged")).toBeVisible({ timeout: 30_000 });
    await page.getByRole("button", { name: "Close" }).first().click();
    await expect(card.getByTestId("finding-resolution")).toContainText("Remove the claim from ND-LB-201");
    await card.getByTestId("finding-fix-applied").click();

    // The Viewer opens the IFU with the fix as tracked changes, and downloads it.
    await expect(page.getByTestId("viewer-note")).toContainText("ND-LB-201", { timeout: 30_000 });
    await expect(page.getByTestId("viewer-fix")).toHaveCount(1);
    await expect(page.getByTestId("viewer-fix")).toContainText("C-06");
    const viewerFrame = () => page.frameLocator('[data-testid="viewer-preview"] iframe');
    await expect(viewerFrame().locator("del").filter({ hasText: "rectal" }).first()).toBeVisible({ timeout: 30_000 });
    await expect(viewerFrame().locator("del").filter({ hasText: "Rectal swab" })).toHaveCount(1);
    await expect(viewerFrame().getByText("Art. 50(2)", { exact: false }).first()).toBeAttached();
    await page.getByRole("button", { name: "As uploaded" }).click();
    await expect(viewerFrame().getByText("Instructions for use").first()).toBeVisible({ timeout: 30_000 });
    await expect(viewerFrame().locator("del")).toHaveCount(0);
    await page.getByRole("button", { name: /^With fixes/ }).click();
    await expect(viewerFrame().locator("del").first()).toBeVisible({ timeout: 30_000 });
    const downloadPromise = page.waitForEvent("download");
    await page.getByTestId("viewer-preview").getByRole("link", { name: "Download" }).click();
    const download = await downloadPromise;
    expect(download.suggestedFilename()).toBe("07_ND-LB-201_Instructions_for_use_andrei-fixes.docx");
    const patchedPath = testInfo.outputPath(download.suggestedFilename());
    await download.saveAs(patchedPath);
    const patched = new PizZip(fs.readFileSync(patchedPath));
    expect(patched.file("word/document.xml")!.asText()).toContain('w:author="Andrei (AI-drafted)"');
    expect(patched.file("word/comments.xml")!.asText()).toContain("Art. 50(2)");

    // Download all: every document in one zip, the IFU as its working copy.
    const zipPromise = page.waitForEvent("download");
    await page.getByTestId("viewer-download-zip").click();
    const zipDownload = await zipPromise;
    expect(zipDownload.suggestedFilename()).toMatch(/^Fix loop.*\.zip$/);
    const zipped = new PizZip(fs.readFileSync(await zipDownload.path()));
    const entries = Object.keys(zipped.files).filter((name) => !zipped.files[name]!.dir);
    expect(entries.length).toBeGreaterThan(10);
    const fixedEntry = entries.find((name) => name.endsWith("07_ND-LB-201_Instructions_for_use_andrei-fixes.docx"));
    expect(fixedEntry, entries.join("\n")).toBeTruthy();
    expect(new PizZip(zipped.file(fixedEntry!)!.asUint8Array()).file("word/document.xml")!.asText()).toContain("Andrei (AI-drafted)");

    // Re-upload the patched IFU as the next revision of ND-LB-201.
    await dossierTab(page, "Documents").click();
    await page.getByTestId("dossier-file-input").setInputFiles(patchedPath);
    await expect(page.getByTestId("dossier-file-counts")).toContainText("14 read", { timeout: 90_000 });
    await dossierTab(page, "Findings").click();
    await page.getByTestId("run-checks").click();
    await expect(page.getByTestId("snapshot-name")).toHaveText("S2", { timeout: 120_000 });
    await page.getByTestId("snapshot-compare").click();
    const verified = page.getByTestId("diff-verified");
    await expect(verified).toContainText("The IFU claims rectal swabs");
    await expect(page.getByTestId("diff-counts").locator('[data-count="New"]')).toContainText("0");
    await expect(page.getByTestId("diff-counts").locator('[data-count="Reopened"]')).toContainText("0");
  });

  test("choose & fix: the reviewer takes the flagged document's side and the other document is fixed instead", async ({ page }) => {
    test.setTimeout(180_000);
    dossierId = await createDossierViaUi(page, uniqueDossierName("Choose side"));
    await saveScopeViaApi(page, dossierId, "C");
    await dossierTab(page, "Documents").click();
    await page.getByTestId("dossier-file-input").setInputFiles({
      name: "v1.zip",
      mimeType: "application/zip",
      buffer: buildMockDossierZip({ versions: ["v1"], extras: false }),
    });
    await expect(page.getByTestId("dossier-register")).toContainText("ND-LB-201", { timeout: 90_000 });
    const s1 = await page.request.post(`/api/dossiers/${dossierId}/snapshots`, { data: { label: "" }, timeout: 120_000 });
    expect(s1.ok(), await s1.text()).toBeTruthy();

    await dossierTab(page, "Findings").click();
    // MD-005: the DoC names the device differently from the device description (C-03, fixed by rule).
    const card = page.getByTestId("finding-card").filter({ hasText: "ND-QA-901 names the device" });
    await expect(card.getByTestId("finding-kind")).toHaveText("Inconsistency");
    await card.getByRole("button", { name: "Confirm" }).click();
    await page.getByRole("button", { name: /^Reviewed/ }).click();
    await card.getByTestId("patch-open").click();
    const dialog = page.getByTestId("patch-dialog");
    const choices = dialog.getByTestId("patch-choice");
    await expect(choices).toHaveCount(2);
    await expect(choices.first()).toContainText("the check's assumption");
    await expect(choices.first().locator("input")).toBeChecked();
    await expect(dialog.getByTestId("patch-target")).toContainText("ND-QA-901");

    // Take the DoC's side: the device description is the document to change, and the scope must follow.
    await choices.nth(1).click();
    await expect(choices.nth(1)).toContainText("Scope tab");
    const target = dialog.getByTestId("patch-target");
    await expect(target).toHaveCount(1);
    await expect(target).toContainText("ND-TD-101");
    await target.getByTestId("patch-draft").click();
    await expect(target.getByTestId("patch-preview")).toContainText("replaced by rule", { timeout: 60_000 });
    await target.getByTestId("patch-apply").click();
    await expect(target.getByTestId("patch-staged")).toBeVisible({ timeout: 30_000 });
    await expect(choices.nth(1)).toContainText("saved decision");

    // Going back to the check's side discards the fix made for the other side.
    await choices.first().click();
    await expect(page.getByTestId("patch-discard-warning")).toContainText("ND-TD-101");
    await page.getByTestId("patch-save-choice").click();
    await expect(choices.first()).toContainText("saved decision", { timeout: 30_000 });
    await expect(dialog.getByTestId("patch-staged")).toHaveCount(0);
    await page.getByRole("button", { name: "Close" }).first().click();
    await expect(card.getByTestId("finding-resolution")).toContainText("is correct");
    await expect(card.getByTestId("finding-fix-applied")).toHaveCount(0);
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
