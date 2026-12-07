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

/** The requirement catalogue each framework is checked against (all drafts pending RA review). */
export const FRAMEWORK_CATALOGUE: Record<Framework, string> = { ivdr: "IVDR Catalogue v1", mdr: "MDR Catalogue v1", us: "FDA Catalogue v1" };

/** "IVDR Catalogue v1", "MDR Catalogue v1 and FDA Catalogue v1". */
export function catalogueNames(frameworks: readonly Framework[]): string {
  const names = frameworks.map((f) => FRAMEWORK_CATALOGUE[f]);
  return names.length > 1 ? `${names.slice(0, -1).join(", ")} and ${names.at(-1)}` : (names[0] ?? FRAMEWORK_CATALOGUE.ivdr);
}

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
