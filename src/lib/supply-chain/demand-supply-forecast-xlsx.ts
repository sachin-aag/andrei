import ExcelJS from "exceljs";
import {
  FORECAST_MARKETS,
  FORECAST_SITES,
  OPERATING_WEEKS,
  STRATEGIC_WEEKS,
  buildDemandSupplyForecast,
  formatForecastDate,
  orderStatusCounts,
  siteWeeksFor,
  type ForecastPlan,
} from "./demand-supply-forecast";

const HEADER_FILL: ExcelJS.Fill = {
  type: "pattern",
  pattern: "solid",
  fgColor: { argb: "FF1F4E79" },
};
const HEADER_FONT: Partial<ExcelJS.Font> = {
  bold: true,
  color: { argb: "FFFFFFFF" },
};
const TITLE_FONT: Partial<ExcelJS.Font> = { bold: true, size: 16 };
const SECTION_FONT: Partial<ExcelJS.Font> = { bold: true, size: 13 };
const LATE_FILL: ExcelJS.Fill = {
  type: "pattern",
  pattern: "solid",
  fgColor: { argb: "FFF4C7C3" },
};
const THIN: Partial<ExcelJS.Borders> = {
  top: { style: "thin", color: { argb: "FFD0D7DE" } },
  left: { style: "thin", color: { argb: "FFD0D7DE" } },
  bottom: { style: "thin", color: { argb: "FFD0D7DE" } },
  right: { style: "thin", color: { argb: "FFD0D7DE" } },
};

function header(cell: ExcelJS.Cell): void {
  cell.fill = HEADER_FILL;
  cell.font = HEADER_FONT;
  cell.alignment = { vertical: "middle", horizontal: "center", wrapText: true };
  cell.border = THIN;
}

function body(cell: ExcelJS.Cell, late = false): void {
  cell.border = THIN;
  cell.alignment = { vertical: "middle", horizontal: "center" };
  if (late) {
    cell.fill = LATE_FILL;
    cell.font = { bold: true, color: { argb: "FF9B1C1C" } };
  }
}

function addStartHere(workbook: ExcelJS.Workbook, plan: ForecastPlan): void {
  const sheet = workbook.addWorksheet("Start here", {
    views: [{ showGridLines: false }],
  });
  sheet.getColumn(1).width = 28;
  sheet.getColumn(2).width = 88;
  sheet.getCell("A1").value = "Demand and supply forecast";
  sheet.getCell("A1").font = TITLE_FONT;
  sheet.mergeCells("A1:B1");

  const rows: [string, string][] = [
    [
      "What this file is",
      "A viewing copy of the 6-week operating plan and the 52-week forecast. Numbers are synthetic sample data.",
    ],
    [
      "Sites",
      FORECAST_SITES.map(
        (site) => `${site.name}, ${site.country} (${site.role})`
      ).join("; "),
    ],
    [
      "Markets",
      "Most demand is United States and United Kingdom, plus Canada, Germany, and Ireland.",
    ],
    [
      "6-week operating plan",
      "What each site will make over the next 6 weeks, and which orders are on track or late.",
    ],
    [
      "52-week forecast",
      "The same demand and build plan across a year, one row per week. Weeks 1-6 match the operating plan.",
    ],
    [
      "How to read a week",
      "Demand is what customers need. Planned is what the sites will make. Capacity is what the sites can make.",
    ],
    [
      "Plan starts",
      `Week 1 starts ${formatForecastDate(plan.week1Start)}. Values are in ${plan.currency}.`,
    ],
  ];

  rows.forEach(([label, text], index) => {
    const row = index + 3;
    sheet.getCell(row, 1).value = label;
    sheet.getCell(row, 1).font = { bold: true };
    sheet.getCell(row, 2).value = text;
    sheet.getCell(row, 2).alignment = { wrapText: true, vertical: "top" };
    sheet.getRow(row).height = 32;
  });
}

function addOperatingSummary(workbook: ExcelJS.Workbook, plan: ForecastPlan): void {
  const sheet = workbook.addWorksheet("6-week summary", {
    views: [{ state: "frozen", ySplit: 4 }],
    pageSetup: { orientation: "landscape", fitToPage: true, fitToWidth: 1 },
  });
  sheet.getCell("A1").value = "6-week operating summary";
  sheet.getCell("A1").font = TITLE_FONT;
  sheet.mergeCells("A1:H1");
  sheet.getCell("A2").value =
    "Order status and site capacity for the firm 6-week window.";
  sheet.mergeCells("A2:H2");

  const counts = orderStatusCounts(plan);
  const statusHeaders = ["On track", "Delayed", "Overdue", "Dispatched", "Total"];
  statusHeaders.forEach((label, index) => {
    const cell = sheet.getCell(4, index + 1);
    cell.value = label;
    header(cell);
  });
  const statusValues = [
    counts["On track"],
    counts.Delayed,
    counts.Overdue,
    counts.Dispatched,
    plan.orders.length,
  ];
  statusValues.forEach((value, index) => {
    const cell = sheet.getCell(5, index + 1);
    cell.value = value;
    body(cell, index === 1 || index === 2 ? value > 0 : false);
  });

  sheet.getCell("A7").value = "Capacity vs plan by site (units)";
  sheet.getCell("A7").font = SECTION_FONT;

  const weekHeaders = ["Site", "Measure", "W1", "W2", "W3", "W4", "W5", "W6", "6-week total"];
  weekHeaders.forEach((label, index) => {
    const cell = sheet.getCell(8, index + 1);
    cell.value = label;
    header(cell);
    sheet.getColumn(index + 1).width = index < 2 ? 22 : 14;
  });

  let row = 9;
  for (const site of FORECAST_SITES) {
    const weeks = siteWeeksFor(plan, site.id, OPERATING_WEEKS);
    const measures: ["Capacity" | "Planned" | "Utilisation", (item: (typeof weeks)[number]) => number][] = [
      ["Capacity", (item) => item.capacity],
      ["Planned", (item) => item.planned],
      ["Utilisation", (item) => item.utilisation],
    ];
    measures.forEach(([measure, valueOf], measureIndex) => {
      sheet.getCell(row, 1).value = measureIndex === 0 ? site.name : "";
      sheet.getCell(row, 2).value = measure;
      sheet.getCell(row, 1).border = THIN;
      sheet.getCell(row, 2).border = THIN;
      let total = 0;
      weeks.forEach((item, index) => {
        const cell = sheet.getCell(row, index + 3);
        const value = valueOf(item);
        cell.value = measure === "Utilisation" ? value : value;
        if (measure === "Utilisation") cell.numFmt = "0%";
        else {
          cell.numFmt = "#,##0";
          total += value;
        }
        body(cell, measure === "Utilisation" && value > 1);
      });
      const totalCell = sheet.getCell(row, 9);
      if (measure === "Utilisation") {
        const planned = weeks.reduce((sum, item) => sum + item.planned, 0);
        const capacity = weeks.reduce((sum, item) => sum + item.capacity, 0);
        totalCell.value = planned / capacity;
        totalCell.numFmt = "0%";
      } else {
        totalCell.value = total;
        totalCell.numFmt = "#,##0";
      }
      body(totalCell);
      row += 1;
    });
  }
}

function addOrdersSheet(workbook: ExcelJS.Workbook, plan: ForecastPlan): void {
  const sheet = workbook.addWorksheet("Orders", {
    views: [{ state: "frozen", ySplit: 4 }],
  });
  sheet.getCell("A1").value = "Open orders in the 6-week window";
  sheet.getCell("A1").font = TITLE_FONT;
  sheet.mergeCells("A1:J1");
  sheet.getCell("A2").value =
    "Sample orders for viewing. Red status means the order is late.";

  const headers = [
    "Order",
    "Customer",
    "Market",
    "Format",
    "Quantity",
    "Value (USD)",
    "Due date",
    "Site",
    "Status",
    "Note",
  ];
  headers.forEach((label, index) => {
    const cell = sheet.getCell(4, index + 1);
    cell.value = label;
    header(cell);
    sheet.getColumn(index + 1).width = index === 9 ? 42 : 18;
  });

  plan.orders.forEach((order, index) => {
    const row = 5 + index;
    const values: (string | number)[] = [
      order.orderNo,
      order.customer,
      order.market,
      order.format,
      order.quantity,
      order.valueUsd,
      formatForecastDate(order.dueDate),
      order.site,
      order.status,
      order.note,
    ];
    const late = order.status === "Delayed" || order.status === "Overdue";
    values.forEach((value, col) => {
      const cell = sheet.getCell(row, col + 1);
      cell.value = value;
      if (col === 4 || col === 5) cell.numFmt = "#,##0";
      body(cell, late && col === 8);
    });
  });
}

function addStrategicSheet(workbook: ExcelJS.Workbook, plan: ForecastPlan): void {
  const sheet = workbook.addWorksheet("52-week forecast", {
    views: [{ state: "frozen", ySplit: 4 }],
    pageSetup: { orientation: "landscape", fitToPage: true, fitToWidth: 1 },
  });
  sheet.getCell("A1").value = "52-week strategic forecast";
  sheet.getCell("A1").font = TITLE_FONT;
  sheet.mergeCells("A1:L1");
  sheet.getCell("A2").value =
    "One row is one week. Weeks 1-6 are the operating plan. Later weeks are the year outlook.";
  sheet.mergeCells("A2:L2");

  const headers = [
    "Week",
    "Week starts",
    "Month",
    "Demand",
    "Firm demand",
    "Forecast demand",
    "New Jersey planned",
    "Massachusetts planned",
    "Cambridge planned",
    "Network planned",
    "Network capacity",
    "Utilisation",
  ];
  headers.forEach((label, index) => {
    const cell = sheet.getCell(4, index + 1);
    cell.value = label;
    header(cell);
    sheet.getColumn(index + 1).width = index < 3 ? 14 : 18;
  });

  for (let week = 1; week <= STRATEGIC_WEEKS; week += 1) {
    const summary = plan.weeks[week - 1]!;
    const nj = plan.siteWeeks.find(
      (row) => row.siteId === "new_jersey" && row.week === week
    )!;
    const ma = plan.siteWeeks.find(
      (row) => row.siteId === "massachusetts" && row.week === week
    )!;
    const cam = plan.siteWeeks.find(
      (row) => row.siteId === "cambridge" && row.week === week
    )!;
    const values: (string | number)[] = [
      week,
      formatForecastDate(summary.weekStart),
      summary.month,
      summary.demand,
      summary.firmDemand,
      summary.forecastDemand,
      nj.planned,
      ma.planned,
      cam.planned,
      summary.planned,
      summary.capacity,
      summary.utilisation,
    ];
    values.forEach((value, index) => {
      const cell = sheet.getCell(week + 4, index + 1);
      cell.value = value;
      if (index >= 3 && index <= 10) cell.numFmt = "#,##0";
      if (index === 11) cell.numFmt = "0%";
      body(cell, index === 11 && summary.utilisation < 0.7);
      if (week <= OPERATING_WEEKS && index === 0) cell.font = { bold: true };
    });
  }

  const demandStart = STRATEGIC_WEEKS + 7;
  sheet.getCell(demandStart, 1).value = "Demand by market (units due that week)";
  sheet.getCell(demandStart, 1).font = SECTION_FONT;

  const marketHeaderRow = demandStart + 1;
  sheet.getCell(marketHeaderRow, 1).value = "Week";
  header(sheet.getCell(marketHeaderRow, 1));
  FORECAST_MARKETS.forEach((market, index) => {
    const cell = sheet.getCell(marketHeaderRow, index + 2);
    cell.value = market.name;
    header(cell);
  });

  for (let week = 1; week <= STRATEGIC_WEEKS; week += 1) {
    const row = marketHeaderRow + week;
    const weekCell = sheet.getCell(row, 1);
    weekCell.value = week;
    body(weekCell);
    FORECAST_MARKETS.forEach((market, index) => {
      const item = plan.marketWeeks.find(
        (entry) => entry.week === week && entry.marketId === market.id
      )!;
      const cell = sheet.getCell(row, index + 2);
      cell.value = item.demand;
      cell.numFmt = "#,##0";
      body(cell);
    });
  }
}

export async function buildDemandSupplyForecastXlsx(
  plan: ForecastPlan = buildDemandSupplyForecast()
): Promise<Uint8Array> {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = "Andrei";
  workbook.created = new Date();
  workbook.title = "Demand and supply forecast";

  addStartHere(workbook, plan);
  addOperatingSummary(workbook, plan);
  addOrdersSheet(workbook, plan);
  addStrategicSheet(workbook, plan);

  const buffer = await workbook.xlsx.writeBuffer();
  return new Uint8Array(buffer);
}
