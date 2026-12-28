import { resolveCustomerId, type CustomerId } from "@/lib/customers/resolve";

export type ChartBrandColors = {
  brand100: string;
  brand200: string;
  brand400: string;
  brand500: string;
  brand600: string;
  brand800: string;
  grid: string;
  axis: string;
  /** Body ink — matches the `--foreground` token for the pack. */
  foreground: string;
  plotFill: string;
  limit: string;
  series: readonly string[];
};

const DEMO: ChartBrandColors = {
  brand100: "#d9e6f5",
  brand200: "#b3cce9",
  brand400: "#5b8ad0",
  brand500: "#3d6fb5",
  brand600: "#001838",
  brand800: "#061528",
  grid: "#e2e8f2",
  axis: "#5b6b82",
  foreground: "#0f1e33",
  plotFill: "#ffffff",
  limit: "#dc2626",
  // Legend / group fills: hue-separated, not a brand-blue ramp. Never spec-limit red.
  series: [
    "#001838",
    "#d97706",
    "#0d9488",
    "#7c3aed",
    "#4d7c0f",
    "#db2777",
    "#075985",
    "#b45309",
  ],
};

const MJ: ChartBrandColors = {
  brand100: "#d6d1ff",
  brand200: "#a9a1f7",
  brand400: "#5b4fe0",
  brand500: "#403ac8",
  brand600: "#133782",
  brand800: "#13122e",
  grid: "#e5e5e5",
  axis: "#5c5c72",
  foreground: "#16162b",
  plotFill: "#ffffff",
  limit: "#dc2626",
  series: [
    "#133782",
    "#d97706",
    "#0d9488",
    "#4d7c0f",
    "#db2777",
    "#7c3aed",
    "#075985",
    "#b45309",
  ],
};

const CONVERGENT: ChartBrandColors = {
  brand100: "#cfeaf8",
  brand200: "#9fd4f0",
  brand400: "#3aabd9",
  brand500: "#009ddc",
  brand600: "#0079c1",
  brand800: "#043e64",
  grid: "#d5e6f0",
  axis: "#4d6a80",
  foreground: "#0c2740",
  plotFill: "#ffffff",
  limit: "#dc2626",
  series: [
    "#0079c1",
    "#d97706",
    "#15803d",
    "#7c3aed",
    "#db2777",
    "#a16207",
    "#0f766e",
    "#9a3412",
  ],
};

const AMI: ChartBrandColors = {
  brand100: "#ffe4d1",
  brand200: "#ffc8a3",
  brand400: "#ff8a3d",
  brand500: "#fa7618",
  brand600: "#e05f0c",
  brand800: "#192436",
  grid: "#eadfd6",
  axis: "#5c6570",
  foreground: "#071c35",
  plotFill: "#ffffff",
  limit: "#dc2626",
  series: [
    "#fa7618",
    "#24aeb1",
    "#7c3aed",
    "#4d7c0f",
    "#075985",
    "#db2777",
    "#d97706",
    "#0d9488",
  ],
};

const XPER: ChartBrandColors = {
  brand100: "#d0e3f4",
  brand200: "#a1c7e9",
  brand400: "#3d8ac7",
  brand500: "#1a6bb3",
  brand600: "#0a4e9b",
  brand800: "#062b54",
  grid: "#d5e0ec",
  axis: "#4d6780",
  foreground: "#0a2748",
  plotFill: "#ffffff",
  limit: "#dc2626",
  series: [
    "#0a4e9b",
    "#ed1c6f",
    "#0d9488",
    "#7c3aed",
    "#4d7c0f",
    "#d97706",
    "#075985",
    "#b45309",
  ],
};

const LANCESOFT: ChartBrandColors = {
  brand100: "#d9e3f2",
  brand200: "#b3c6e4",
  brand400: "#5b7eaf",
  brand500: "#2f5284",
  brand600: "#152d53",
  brand800: "#0c1b32",
  grid: "#d9e1ee",
  axis: "#4d5b70",
  foreground: "#101828",
  plotFill: "#ffffff",
  limit: "#dc2626",
  series: [
    "#152d53",
    "#d97706",
    "#0d9488",
    "#7c3aed",
    "#4d7c0f",
    "#db2777",
    "#075985",
    "#b45309",
  ],
};

const BY_PACK: Record<CustomerId, ChartBrandColors> = {
  demo: DEMO,
  mj: MJ,
  convergent: CONVERGENT,
  "3xper": XPER,
  ami: AMI,
  lancesoft: LANCESOFT,
};

export function chartBrandColors(
  packId: CustomerId = resolveCustomerId()
): ChartBrandColors {
  return BY_PACK[packId];
}

export function seriesFill(colors: ChartBrandColors, seriesIndex: number): string {
  return colors.series[seriesIndex % colors.series.length]!;
}
