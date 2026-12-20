import ExcelJS from "exceljs";
import { describe, expect, it } from "vitest";
import { FORECAST_FORBIDDEN_TERMS } from "./demand-supply-forecast";
import { buildDemandSupplyForecastXlsx } from "./demand-supply-forecast-xlsx";

function workbookText(workbook: ExcelJS.Workbook): string {
  const parts: string[] = [];
  for (const sheet of workbook.worksheets) {
    parts.push(sheet.name);
    sheet.eachRow((row) => {
      row.eachCell((cell) => {
        if (cell.value != null) parts.push(String(cell.value));
      });
    });
  }
  return parts.join("\n");
}

describe("demand and supply forecast workbook", () => {
  it("builds a viewing workbook with a 6-week plan and 52-week forecast", async () => {
    const bytes = await buildDemandSupplyForecastXlsx();
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(bytes as never);

    expect(workbook.worksheets.map((sheet) => sheet.name)).toEqual([
      "Start here",
      "6-week summary",
      "Orders",
      "52-week forecast",
    ]);

    const start = workbook.getWorksheet("Start here")!;
    expect(String(start.getCell("A1").value)).toMatch(/Demand and supply forecast/i);
    expect(String(start.getCell("B5").value)).toMatch(/United States and United Kingdom/i);
    expect(String(start.getCell("B6").value)).toMatch(/6 weeks/i);

    const summary = workbook.getWorksheet("6-week summary")!;
    expect(String(summary.getCell("A1").value)).toMatch(/6-week/i);
    expect(String(summary.getCell("A9").value)).toMatch(/New Jersey/);
    expect(summary.getCell("C10").value).toBe(1_100_000);

    const orders = workbook.getWorksheet("Orders")!;
    expect(String(orders.getCell("A5").value)).toBe("SO-2401");
    expect(String(orders.getCell("I5").value)).toBe("Overdue");
    expect(String(orders.getCell("C5").value)).toBe("United States");

    const strategic = workbook.getWorksheet("52-week forecast")!;
    expect(String(strategic.getCell("A1").value)).toMatch(/52-week/i);
    expect(strategic.getCell("A5").value).toBe(1);
    expect(strategic.getCell("A56").value).toBe(52);
    expect(String(strategic.getCell("G4").value)).toMatch(/New Jersey/i);

    const text = workbookText(workbook);
    for (const term of FORECAST_FORBIDDEN_TERMS) {
      expect(text.toLowerCase()).not.toContain(term.toLowerCase());
    }
    expect(text).toMatch(/Canada/);
    expect(text).toMatch(/Germany/);
    expect(text).toMatch(/Ireland/);
  });
});
