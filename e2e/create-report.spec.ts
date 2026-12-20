import { expect, test } from "@playwright/test";
import { loginAsEngineer, loginAsManagerWithResponse } from "./helpers/auth";
import {
  createReport,
  deleteReport,
  newReportButton,
  openDemoTemplate,
  openNewReportDialog,
  uniqueDeviationNo,
} from "./helpers/reports";
import { waitForReportEditor } from "./helpers/workspace";

test.describe.configure({ mode: "serial" });

async function openDeviationsTemplate(page: import("@playwright/test").Page) {
  await newReportButton(page).click();
  await openDemoTemplate(page, "Deviations");
}

test.describe("create report", () => {
  let createdReportId: string | null = null;

  test.afterEach(async ({ page }) => {
    if (createdReportId) {
      await deleteReport(page, createdReportId);
      createdReportId = null;
    }
  });

  test.beforeEach(async ({ page }) => {
    await loginAsEngineer(page);
  });

  test("opens the template gallery from New Report", async ({ page }) => {
    await newReportButton(page).click();
    await expect(page).toHaveURL(/\/templates/);
    await expect(page.getByRole("heading", { name: /^templates$/i })).toBeVisible();
    await expect(
      page.getByRole("heading", { name: /^Supply Chain$/i })
    ).toBeVisible();
    await expect(
      page.getByRole("heading", { name: /^Design$/i })
    ).toBeVisible();
    await expect(
      page.getByRole("heading", { name: /^Operations$/i })
    ).toBeVisible();
    await expect(
      page.getByRole("heading", { name: /^Quality$/i })
    ).toBeVisible();
    await expect(
      page.getByRole("heading", { name: /^M&A Integration$/i })
    ).toBeVisible();
    await expect(
      page.getByRole("heading", { name: /^Biocompatibility$/i })
    ).toBeVisible();
    await expect(
      page.getByRole("button", { name: /^Supplier Control Procedure$/i })
    ).toBeVisible();
    await expect(
      page.getByRole("button", { name: /^Vendor Qualification$/i })
    ).toBeVisible();
    await expect(
      page.getByRole("button", { name: /^Supplier Corrective Action Request$/i })
    ).toBeVisible();
    await expect(
      page.getByRole("link", { name: /^Demand & Supply Forecasting$/i })
    ).toBeVisible();
    await expect(
      page.getByRole("button", { name: /^Document & Template Transfer$/i })
    ).toBeVisible();
    await expect(
      page.getByRole("button", { name: /^Complaint & CAPA Migration$/i })
    ).toBeVisible();
    await expect(
      page.getByRole("button", { name: /^Total Material Assessment$/i })
    ).toBeVisible();
    await expect(
      page.getByRole("button", { name: /^Material Composition Declaration$/i })
    ).toBeVisible();
  });

  test("opens create dialog from a template tile", async ({ page }) => {
    await openNewReportDialog(page);
    await expect(page.locator("#documentType")).toHaveCount(0);
    await expect(page.locator("#documentNo")).toBeVisible();
    await expect(page.getByRole("button", { name: /^create$/i })).toBeVisible();
    await expect(page.getByRole("button", { name: /^cancel$/i })).toBeVisible();
  });

  test("shows toast when deviation number is empty", async ({ page }) => {
    await openDeviationsTemplate(page);
    await page.getByRole("button", { name: /^create$/i }).click();
    await expect(page.getByText(/deviation number is required/i)).toBeVisible();
  });

  test("shows toast for duplicate deviation number", async ({ page }) => {
    const deviationNo = uniqueDeviationNo("DUP");
    const created = await createReport(page, { deviationNo });
    createdReportId = created.id;

    await page.goto("/");
    await openDeviationsTemplate(page);
    await page.locator("#documentNo").fill(deviationNo);
    await page.getByRole("button", { name: /^create$/i }).click();
    await expect(
      page.getByText(/already have a report with this document number/i)
    ).toBeVisible();
  });

  test("creates blank report and navigates to editor", async ({ page }) => {
    const deviationNo = uniqueDeviationNo("NEW");
    await openDeviationsTemplate(page);
    await page.locator("#documentNo").fill(deviationNo);
    await page.getByRole("button", { name: /^create$/i }).click();
    await expect(page).toHaveURL(/\/reports\/[^/]+\/edit/, { timeout: 30_000 });
    const match = page.url().match(/\/reports\/([^/]+)\/edit/);
    createdReportId = match?.[1] ?? null;
    await waitForReportEditor(page);
  });

  test("cancel closes dialog", async ({ page }) => {
    await openDeviationsTemplate(page);
    await page.getByRole("button", { name: /^cancel$/i }).click();
    await expect(
      page.getByRole("heading", { name: /create deviations/i })
    ).toHaveCount(0);
    await expect(page.getByRole("heading", { name: /^templates$/i })).toBeVisible();
  });

  test("deletes report from dashboard", async ({ page }) => {
    const created = await createReport(page);
    createdReportId = created.id;
    await page.goto("/");
    await page
      .getByRole("button", { name: new RegExp(`delete report ${created.deviationNo}`, "i") })
      .click();
    await page.getByRole("button", { name: /^delete$/i }).click();
    await expect(page.getByText(/report deleted/i)).toBeVisible();
    createdReportId = null;
  });
});

test("manager does not see New Report button", async ({ page }) => {
  await loginAsManagerWithResponse(page);
  await expect(newReportButton(page)).toHaveCount(0);
});
