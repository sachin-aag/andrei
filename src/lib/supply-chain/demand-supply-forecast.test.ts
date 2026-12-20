import { describe, expect, it } from "vitest";
import {
  FORECAST_FORBIDDEN_TERMS,
  FORECAST_MARKETS,
  FORECAST_ORDERS,
  FORECAST_SITES,
  OPERATING_WEEKS,
  STRATEGIC_WEEKS,
  buildDemandSupplyForecast,
  siteWeeksFor,
} from "./demand-supply-forecast";

describe("demand and supply forecast", () => {
  const plan = buildDemandSupplyForecast();
  const serialized = JSON.stringify(plan);

  it("covers three US and UK sites for 52 weeks", () => {
    expect(FORECAST_SITES.map((site) => site.name)).toEqual([
      "New Jersey",
      "Massachusetts",
      "Cambridge",
    ]);
    expect(FORECAST_SITES.filter((site) => site.country === "United States")).toHaveLength(2);
    expect(FORECAST_SITES.filter((site) => site.country === "United Kingdom")).toHaveLength(1);
    expect(plan.weeks).toHaveLength(STRATEGIC_WEEKS);
    expect(plan.siteWeeks).toHaveLength(FORECAST_SITES.length * STRATEGIC_WEEKS);
    for (const site of FORECAST_SITES) {
      expect(siteWeeksFor(plan, site.id, STRATEGIC_WEEKS)).toHaveLength(
        STRATEGIC_WEEKS
      );
    }
  });

  it("keeps most demand in the United States and United Kingdom", () => {
    const usUk = FORECAST_MARKETS.filter(
      (market) =>
        market.region === "United States" || market.region === "United Kingdom"
    );
    expect(usUk.length).toBeGreaterThan(FORECAST_MARKETS.length / 2);
    const week1 = plan.marketWeeks.filter((row) => row.week === 1);
    const usUkDemand = week1
      .filter((row) =>
        usUk.some((market) => market.id === row.marketId)
      )
      .reduce((sum, row) => sum + row.demand, 0);
    const total = week1.reduce((sum, row) => sum + row.demand, 0);
    expect(usUkDemand / total).toBeGreaterThan(0.7);
  });

  it("uses the 6-week operating plan as the first six weeks of the year forecast", () => {
    for (const site of FORECAST_SITES) {
      const operating = siteWeeksFor(plan, site.id, OPERATING_WEEKS);
      const strategic = siteWeeksFor(plan, site.id, STRATEGIC_WEEKS).slice(
        0,
        OPERATING_WEEKS
      );
      expect(operating).toEqual(strategic);
    }
  });

  it("never plans more than site capacity and includes late sample orders", () => {
    for (const row of plan.siteWeeks) {
      expect(row.planned).toBeLessThanOrEqual(row.capacity);
      expect(row.planned).toBeGreaterThanOrEqual(0);
    }
    expect(FORECAST_ORDERS.some((order) => order.status === "Overdue")).toBe(true);
    expect(FORECAST_ORDERS.some((order) => order.status === "Delayed")).toBe(true);
    expect(
      FORECAST_ORDERS.every((order) =>
        ["United States", "United Kingdom", "Canada", "Germany", "Ireland"].includes(
          order.market
        )
      )
    ).toBe(true);
  });

  it("keeps the viewing plan free of source-workbook identifiers", () => {
    for (const term of FORECAST_FORBIDDEN_TERMS) {
      expect(serialized.toLowerCase()).not.toContain(term.toLowerCase());
    }
  });
});
