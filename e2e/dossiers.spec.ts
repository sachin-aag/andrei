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

  test("keeps dossier holder reports out of the reports list", async ({ page }) => {
    dossierId = await createDossierViaUi(page, uniqueDossierName("Holder check"));
    const response = await page.request.get("/api/reports");
    expect(response.ok()).toBeTruthy();
    const body = (await response.json()) as { reports?: { documentNo: string }[] };
    const docNos = (body.reports ?? []).map((r) => r.documentNo);
    expect(docNos.some((no) => no.startsWith("__dossier_ingest__"))).toBe(false);
  });
});
