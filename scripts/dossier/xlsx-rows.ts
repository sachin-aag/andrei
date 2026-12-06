import ExcelJS from "exceljs";

/** Plain text of an ExcelJS cell value (rich text, hyperlinks, formulas). */
export function cellText(value: ExcelJS.CellValue): string {
  if (value == null) return "";
  if (typeof value === "object") {
    if ("richText" in value) return value.richText.map((run) => run.text).join("").trim();
    if ("text" in value && typeof value.text === "string") return value.text.trim();
    if ("hyperlink" in value && typeof value.hyperlink === "string") return value.hyperlink.trim();
    if ("result" in value) return cellText(value.result as ExcelJS.CellValue);
    if (value instanceof Date) return value.toISOString().slice(0, 10);
  }
  return String(value).trim();
}

/** Rows of a sheet as string arrays, header row first, trailing blanks dropped. */
export async function readSheetRows(
  filePath: string,
  sheetName: string
): Promise<string[][]> {
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.readFile(filePath);
  const sheet = workbook.getWorksheet(sheetName);
  if (!sheet) throw new Error(`Sheet "${sheetName}" not found in ${filePath}`);
  const rows: string[][] = [];
  sheet.eachRow((row) => {
    const values = (row.values as ExcelJS.CellValue[]).slice(1).map(cellText);
    if (values.some((v) => v !== "")) rows.push(values);
  });
  return rows;
}

/** Header-keyed records for a sheet (first row = header). */
export async function readSheetRecords(
  filePath: string,
  sheetName: string
): Promise<Record<string, string>[]> {
  const [header, ...rows] = await readSheetRows(filePath, sheetName);
  if (!header) return [];
  return rows.map((row) =>
    Object.fromEntries(header.map((key, i) => [key, row[i] ?? ""]))
  );
}
