/**
 * Simplified demand and supply forecast for viewing.
 * Built from the 6-week operating plan and 52-week strategic plan shapes,
 * with generic synthetic data for US, UK, and a few other markets.
 */

export const FORECAST_PRODUCT = "Finished units";
export const FORECAST_CURRENCY = "USD";
/** Monday that opens week 1. */
export const FORECAST_WEEK1_START = "2026-12-21";
export const OPERATING_WEEKS = 6;
export const STRATEGIC_WEEKS = 52;

export const FORECAST_SITES = [
  {
    id: "new_jersey",
    name: "New Jersey",
    country: "United States",
    role: "Cartridge and vial lines",
    weeklyCapacity: 1_200_000,
  },
  {
    id: "massachusetts",
    name: "Massachusetts",
    country: "United States",
    role: "Shared cartridge or vial line",
    weeklyCapacity: 480_000,
  },
  {
    id: "cambridge",
    name: "Cambridge",
    country: "United Kingdom",
    role: "Vial line",
    weeklyCapacity: 360_000,
  },
] as const;

export type ForecastSiteId = (typeof FORECAST_SITES)[number]["id"];

export const FORECAST_MARKETS = [
  { id: "us_hospitals", name: "US hospitals", region: "United States" },
  { id: "us_pharmacy", name: "US pharmacy chain", region: "United States" },
  { id: "uk_nhs", name: "UK NHS supply", region: "United Kingdom" },
  { id: "uk_private", name: "UK private hospitals", region: "United Kingdom" },
  { id: "canada", name: "Canada distributor", region: "Canada" },
  { id: "germany", name: "Germany distributor", region: "Germany" },
  { id: "ireland", name: "Ireland distributor", region: "Ireland" },
] as const;

export type ForecastMarketId = (typeof FORECAST_MARKETS)[number]["id"];

export type OrderStatus = "On track" | "Delayed" | "Overdue" | "Dispatched";

export type ForecastOrder = {
  orderNo: string;
  customer: string;
  market: string;
  format: "Cartridge" | "Vial";
  quantity: number;
  valueUsd: number;
  dueDate: string;
  dueWeek: number | "Before plan";
  site: string;
  status: OrderStatus;
  note: string;
};

export type SiteWeek = {
  week: number;
  weekStart: string;
  siteId: ForecastSiteId;
  siteName: string;
  capacity: number;
  planned: number;
  utilisation: number;
};

export type MarketWeek = {
  week: number;
  marketId: ForecastMarketId;
  marketName: string;
  demand: number;
};

export type ForecastWeek = {
  week: number;
  weekStart: string;
  month: string;
  demand: number;
  planned: number;
  capacity: number;
  utilisation: number;
  firmDemand: number;
  forecastDemand: number;
};

export type ForecastPlan = {
  product: string;
  currency: string;
  week1Start: string;
  sites: typeof FORECAST_SITES;
  markets: typeof FORECAST_MARKETS;
  orders: ForecastOrder[];
  siteWeeks: SiteWeek[];
  marketWeeks: MarketWeek[];
  weeks: ForecastWeek[];
};

/** Firm 6-week build plan, in units. Later weeks continue from these rates. */
const OPERATING_PLANNED: Record<ForecastSiteId, readonly number[]> = {
  new_jersey: [1_100_000, 1_150_000, 1_140_000, 1_180_000, 1_080_000, 1_020_000],
  massachusetts: [400_000, 460_000, 420_000, 360_000, 320_000, 280_000],
  cambridge: [280_000, 340_000, 340_000, 300_000, 280_000, 240_000],
};

const MARKET_BASE_DEMAND: Record<ForecastMarketId, number> = {
  us_hospitals: 420_000,
  us_pharmacy: 360_000,
  uk_nhs: 280_000,
  uk_private: 160_000,
  canada: 90_000,
  germany: 80_000,
  ireland: 50_000,
};

export const FORECAST_ORDERS: readonly ForecastOrder[] = [
  {
    orderNo: "SO-2401",
    customer: "US hospitals",
    market: "United States",
    format: "Vial",
    quantity: 400_000,
    valueUsd: 1_280_000,
    dueDate: "2026-12-12",
    dueWeek: "Before plan",
    site: "Cambridge",
    status: "Overdue",
    note: "Ready date slipped past the due date.",
  },
  {
    orderNo: "SO-2402",
    customer: "UK NHS supply",
    market: "United Kingdom",
    format: "Cartridge",
    quantity: 650_000,
    valueUsd: 2_015_000,
    dueDate: "2026-12-18",
    dueWeek: "Before plan",
    site: "New Jersey",
    status: "Delayed",
    note: "Still inside the allowed delay.",
  },
  {
    orderNo: "SO-2403",
    customer: "Germany distributor",
    market: "Germany",
    format: "Cartridge",
    quantity: 600_000,
    valueUsd: 1_980_000,
    dueDate: "2026-12-16",
    dueWeek: "Before plan",
    site: "New Jersey",
    status: "Dispatched",
    note: "Shipped three days after the due date.",
  },
  {
    orderNo: "SO-2404",
    customer: "US pharmacy chain",
    market: "United States",
    format: "Vial",
    quantity: 400_000,
    valueUsd: 1_200_000,
    dueDate: "2026-12-28",
    dueWeek: 2,
    site: "Massachusetts",
    status: "On track",
    note: "",
  },
  {
    orderNo: "SO-2405",
    customer: "UK private hospitals",
    market: "United Kingdom",
    format: "Vial",
    quantity: 300_000,
    valueUsd: 870_000,
    dueDate: "2027-01-06",
    dueWeek: 3,
    site: "Cambridge",
    status: "On track",
    note: "",
  },
  {
    orderNo: "SO-2406",
    customer: "Canada distributor",
    market: "Canada",
    format: "Cartridge",
    quantity: 500_000,
    valueUsd: 1_650_000,
    dueDate: "2027-01-12",
    dueWeek: 4,
    site: "New Jersey",
    status: "Delayed",
    note: "Build finishes one week after the due date.",
  },
  {
    orderNo: "SO-2407",
    customer: "US hospitals",
    market: "United States",
    format: "Cartridge",
    quantity: 700_000,
    valueUsd: 2_240_000,
    dueDate: "2027-01-18",
    dueWeek: 5,
    site: "New Jersey",
    status: "On track",
    note: "",
  },
  {
    orderNo: "SO-2408",
    customer: "Ireland distributor",
    market: "Ireland",
    format: "Vial",
    quantity: 220_000,
    valueUsd: 640_000,
    dueDate: "2027-01-22",
    dueWeek: 5,
    site: "Cambridge",
    status: "On track",
    note: "",
  },
  {
    orderNo: "SO-2409",
    customer: "UK NHS supply",
    market: "United Kingdom",
    format: "Vial",
    quantity: 500_000,
    valueUsd: 1_450_000,
    dueDate: "2027-01-27",
    dueWeek: 6,
    site: "Cambridge",
    status: "On track",
    note: "",
  },
  {
    orderNo: "SO-2410",
    customer: "US pharmacy chain",
    market: "United States",
    format: "Cartridge",
    quantity: 450_000,
    valueUsd: 1_440_000,
    dueDate: "2027-01-29",
    dueWeek: 6,
    site: "Massachusetts",
    status: "On track",
    note: "",
  },
];

function addDays(isoDate: string, days: number): string {
  const date = new Date(`${isoDate}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

export function formatForecastDate(isoDate: string): string {
  const date = new Date(`${isoDate}T00:00:00Z`);
  return date.toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });
}

export function formatUnits(value: number): string {
  return value.toLocaleString("en-US");
}

export function formatUsd(value: number): string {
  return value.toLocaleString("en-US", {
    style: "currency",
    currency: "USD",
    maximumFractionDigits: 0,
  });
}

export function weekStartFor(week: number): string {
  return addDays(FORECAST_WEEK1_START, (week - 1) * 7);
}

function monthLabel(isoDate: string): string {
  const date = new Date(`${isoDate}T00:00:00Z`);
  return date.toLocaleDateString("en-GB", {
    month: "short",
    year: "2-digit",
    timeZone: "UTC",
  });
}

function plannedUnits(siteId: ForecastSiteId, week: number): number {
  if (week <= OPERATING_WEEKS) return OPERATING_PLANNED[siteId][week - 1]!;
  const site = FORECAST_SITES.find((item) => item.id === siteId)!;
  const base = OPERATING_PLANNED[siteId][5]!;
  const seasonal = week % 13 === 0 ? -80_000 : week % 8 === 0 ? 40_000 : 0;
  const maintenance =
    (siteId === "cambridge" && week === 20) ||
    (siteId === "new_jersey" && week === 27)
      ? -180_000
      : 0;
  return Math.max(
    0,
    Math.min(site.weeklyCapacity, base + seasonal + maintenance)
  );
}

const OPERATING_DEMAND_LIFT = [0.95, 1.05, 1.02, 1.08, 0.98, 0.92] as const;

function marketDemand(marketId: ForecastMarketId, week: number): number {
  const base = MARKET_BASE_DEMAND[marketId];
  const lift =
    week <= OPERATING_WEEKS
      ? OPERATING_DEMAND_LIFT[week - 1]!
      : week % 6 === 0
        ? 1.15
        : week % 4 === 0
          ? 0.85
          : 1;
  const growth = 1 + Math.floor((week - 1) / 13) * 0.02;
  return Math.round(base * lift * growth);
}

export function buildDemandSupplyForecast(): ForecastPlan {
  const siteWeeks: SiteWeek[] = [];
  const marketWeeks: MarketWeek[] = [];
  const weeks: ForecastWeek[] = [];

  for (let week = 1; week <= STRATEGIC_WEEKS; week += 1) {
    const weekStart = weekStartFor(week);
    let planned = 0;
    let capacity = 0;
    for (const site of FORECAST_SITES) {
      const sitePlanned = plannedUnits(site.id, week);
      planned += sitePlanned;
      capacity += site.weeklyCapacity;
      siteWeeks.push({
        week,
        weekStart,
        siteId: site.id,
        siteName: site.name,
        capacity: site.weeklyCapacity,
        planned: sitePlanned,
        utilisation: sitePlanned / site.weeklyCapacity,
      });
    }

    let demand = 0;
    for (const market of FORECAST_MARKETS) {
      const qty = marketDemand(market.id, week);
      demand += qty;
      marketWeeks.push({
        week,
        marketId: market.id,
        marketName: market.name,
        demand: qty,
      });
    }

    const firmDemand =
      week <= OPERATING_WEEKS ? demand : Math.round(demand * 0.65);
    weeks.push({
      week,
      weekStart,
      month: monthLabel(weekStart),
      demand,
      planned,
      capacity,
      utilisation: planned / capacity,
      firmDemand,
      forecastDemand: demand - firmDemand,
    });
  }

  return {
    product: FORECAST_PRODUCT,
    currency: FORECAST_CURRENCY,
    week1Start: FORECAST_WEEK1_START,
    sites: FORECAST_SITES,
    markets: FORECAST_MARKETS,
    orders: [...FORECAST_ORDERS],
    siteWeeks,
    marketWeeks,
    weeks,
  };
}

export function siteWeeksFor(
  plan: ForecastPlan,
  siteId: ForecastSiteId,
  weekCount: number
): SiteWeek[] {
  return plan.siteWeeks.filter(
    (row) => row.siteId === siteId && row.week <= weekCount
  );
}

export function orderStatusCounts(plan: ForecastPlan): Record<OrderStatus, number> {
  const counts: Record<OrderStatus, number> = {
    "On track": 0,
    Delayed: 0,
    Overdue: 0,
    Dispatched: 0,
  };
  for (const order of plan.orders) counts[order.status] += 1;
  return counts;
}

export const FORECAST_XLSX_FILENAME = "demand-supply-forecast.xlsx";
export const FORECAST_DOWNLOAD_PATH = "/api/templates/demand-supply-forecast";
export const FORECAST_PAGE_PATH = "/templates/demand-supply-forecast";

/** Strings that must never appear in the generic viewing workbook. */
export const FORECAST_FORBIDDEN_TERMS = [
  "MJ",
  "Taloja",
  "Pune",
  "Epigen",
  "Lupin",
  "BJC",
  "Insulin",
  "INR",
  "SAP",
  "Republic Day",
  "Gandhi",
] as const;
