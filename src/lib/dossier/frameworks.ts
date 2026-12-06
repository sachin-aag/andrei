/**
 * Regulatory frameworks a dossier is checked against (plan 2). The scope's
 * device type and markets decide them: an IVD placed on the EU market is
 * checked against the IVDR, on the US market against FDA rules. Checks,
 * catalogues and slots declare the frameworks they belong to instead of
 * branching on the scope.
 */

export const MARKETS = ["eu", "us"] as const;
export type Market = (typeof MARKETS)[number];

export const MARKET_LABEL: Record<Market, string> = { eu: "EU", us: "US" };

export const FRAMEWORKS = ["ivdr", "mdr", "us"] as const;
export type Framework = (typeof FRAMEWORKS)[number];

export const FRAMEWORK_LABEL: Record<Framework, string> = { ivdr: "IVDR", mdr: "MDR", us: "FDA" };

export const FRAMEWORK_MARKET: Record<Framework, Market> = { ivdr: "eu", mdr: "eu", us: "us" };

export type DeviceType = "ivd" | "md";
export type MarketScope = { product: DeviceType; marketsEu: boolean; marketsUs: boolean };

export function activeMarkets(scope: Pick<MarketScope, "marketsEu" | "marketsUs">): Market[] {
  return MARKETS.filter((market) => (market === "eu" ? scope.marketsEu : scope.marketsUs));
}

/** The EU regulation for each device type. */
export const EU_FRAMEWORK: Record<DeviceType, Framework> = { ivd: "ivdr", md: "mdr" };

export function activeFrameworks(scope: MarketScope): Framework[] {
  return activeMarkets(scope).map((market) => (market === "eu" ? EU_FRAMEWORK[scope.product] : "us"));
}
