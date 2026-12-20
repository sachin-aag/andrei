"use client";

import { Download } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  FORECAST_DOWNLOAD_PATH,
  FORECAST_SITES,
  OPERATING_WEEKS,
  STRATEGIC_WEEKS,
  formatForecastDate,
  formatUnits,
  formatUsd,
  orderStatusCounts,
  siteWeeksFor,
  type ForecastPlan,
  type OrderStatus,
} from "@/lib/supply-chain/demand-supply-forecast";
import { cn } from "@/lib/utils";

const STATUS_CLASS: Record<OrderStatus, string> = {
  "On track": "text-emerald-800",
  Delayed: "font-semibold text-amber-800",
  Overdue: "font-semibold text-red-700",
  Dispatched: "text-[var(--muted-foreground)]",
};

function percent(value: number): string {
  return `${Math.round(value * 100)}%`;
}

function StatusCell({ status }: { status: OrderStatus }) {
  return <span className={STATUS_CLASS[status]}>{status}</span>;
}

function OperatingSiteTable({
  plan,
  siteId,
  siteName,
  role,
}: {
  plan: ForecastPlan;
  siteId: (typeof FORECAST_SITES)[number]["id"];
  siteName: string;
  role: string;
}) {
  const rows = siteWeeksFor(plan, siteId, OPERATING_WEEKS);
  return (
    <section className="overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--card)]">
      <h3 className="border-b border-[var(--border)] px-4 py-3 text-sm font-semibold">
        {siteName}
        <span className="ml-2 font-normal text-[var(--muted-foreground)]">
          {role}
        </span>
      </h3>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[760px] text-sm">
          <thead>
            <tr className="bg-[var(--secondary)] text-left">
              <th className="whitespace-nowrap px-4 py-2 font-medium">What to look at</th>
              {rows.map((row) => (
                <th key={row.week} className="whitespace-nowrap px-3 py-2 text-center font-medium">
                  <div>Week {row.week}</div>
                  <div className="text-xs font-normal text-[var(--muted-foreground)]">
                    {formatForecastDate(row.weekStart)}
                  </div>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {(
              [
                ["Capacity", (row: (typeof rows)[number]) => formatUnits(row.capacity)],
                ["Planned", (row: (typeof rows)[number]) => formatUnits(row.planned)],
                ["Utilisation", (row: (typeof rows)[number]) => percent(row.utilisation)],
              ] as const
            ).map(([label, valueOf]) => (
              <tr key={label} className="border-t border-[var(--border)]">
                <th className="whitespace-nowrap px-4 py-2 text-left font-medium">{label}</th>
                {rows.map((row) => (
                  <td
                    key={row.week}
                    className={cn(
                      "whitespace-nowrap px-3 py-2 text-center tabular-nums",
                      label === "Utilisation" &&
                        row.utilisation >= 0.95 &&
                        "bg-amber-50 font-medium"
                    )}
                  >
                    {valueOf(row)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

export function DemandSupplyForecastView({ plan }: { plan: ForecastPlan }) {
  const counts = orderStatusCounts(plan);
  const lateOrders = plan.orders.filter(
    (order) => order.status === "Delayed" || order.status === "Overdue"
  );

  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">
            Demand & Supply Forecasting
          </h1>
          <p className="mt-1 max-w-2xl text-sm text-[var(--muted-foreground)]">
            A viewing copy of the 6-week operating plan and 52-week forecast.
            Demand is what customers need. Planned is what the three sites will
            make. Figures are synthetic sample data in {plan.currency}, mostly
            United States and United Kingdom.
          </p>
        </div>
        <Button asChild>
          <a href={FORECAST_DOWNLOAD_PATH}>
            <Download aria-hidden="true" />
            Download Excel
          </a>
        </Button>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {FORECAST_SITES.map((site) => (
          <div
            key={site.id}
            className="rounded-xl border border-[var(--border)] bg-[var(--card)] px-4 py-3"
          >
            <div className="text-sm font-semibold">{site.name}</div>
            <div className="text-xs text-[var(--muted-foreground)]">
              {site.country}
            </div>
            <div className="mt-2 whitespace-nowrap text-sm tabular-nums">
              {formatUnits(site.weeklyCapacity)} units / week
            </div>
          </div>
        ))}
        <div className="rounded-xl border border-[var(--border)] bg-[var(--card)] px-4 py-3">
          <div className="text-sm font-semibold">Open orders</div>
          <div className="text-xs text-[var(--muted-foreground)]">
            6-week window
          </div>
          <div className="mt-2 text-sm tabular-nums">
            {plan.orders.length} orders · {lateOrders.length} late
          </div>
        </div>
      </div>

      <Tabs defaultValue="operating">
        <TabsList className="max-w-xl">
          <TabsTrigger value="operating">6-week operating plan</TabsTrigger>
          <TabsTrigger value="strategic">52-week forecast</TabsTrigger>
        </TabsList>

        <TabsContent value="operating" className="mt-4 flex flex-col gap-4">
          <p className="text-sm text-[var(--muted-foreground)]">
            Manufacturing plan for New Jersey, Massachusetts, and Cambridge for
            the next 6 weeks, starting {formatForecastDate(plan.week1Start)}.
          </p>

          <section className="overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--card)]">
            <h3 className="border-b border-[var(--border)] px-4 py-3 text-sm font-semibold">
              Order status
            </h3>
            <div className="grid grid-cols-2 gap-3 px-4 py-4 sm:grid-cols-4">
              {(
                ["On track", "Delayed", "Overdue", "Dispatched"] as const
              ).map((status) => (
                <div key={status}>
                  <div className="text-xs text-[var(--muted-foreground)]">
                    {status}
                  </div>
                  <div
                    className={cn(
                      "text-lg font-semibold tabular-nums",
                      STATUS_CLASS[status]
                    )}
                  >
                    {counts[status]}
                  </div>
                </div>
              ))}
            </div>
          </section>

          {FORECAST_SITES.map((site) => (
            <OperatingSiteTable
              key={site.id}
              plan={plan}
              siteId={site.id}
              siteName={`${site.name}, ${site.country}`}
              role={site.role}
            />
          ))}

          <section className="overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--card)]">
            <h3 className="border-b border-[var(--border)] px-4 py-3 text-sm font-semibold">
              Network demand vs plan
            </h3>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[760px] text-sm">
                <thead>
                  <tr className="bg-[var(--secondary)] text-left">
                    <th className="whitespace-nowrap px-4 py-2 font-medium">What to look at</th>
                    {plan.weeks.slice(0, OPERATING_WEEKS).map((week) => (
                      <th
                        key={week.week}
                        className="whitespace-nowrap px-3 py-2 text-center font-medium"
                      >
                        Week {week.week}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {(
                    [
                      ["Demand", (week: (typeof plan.weeks)[number]) => formatUnits(week.demand)],
                      ["Planned", (week: (typeof plan.weeks)[number]) => formatUnits(week.planned)],
                      ["Capacity", (week: (typeof plan.weeks)[number]) => formatUnits(week.capacity)],
                    ] as const
                  ).map(([label, valueOf]) => (
                    <tr key={label} className="border-t border-[var(--border)]">
                      <th className="whitespace-nowrap px-4 py-2 text-left font-medium">{label}</th>
                      {plan.weeks.slice(0, OPERATING_WEEKS).map((week) => (
                        <td
                          key={week.week}
                          className="whitespace-nowrap px-3 py-2 text-center tabular-nums"
                        >
                          {valueOf(week)}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          <section className="overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--card)]">
            <h3 className="border-b border-[var(--border)] px-4 py-3 text-sm font-semibold">
              Open orders
            </h3>
            {plan.orders.length === 0 ? (
              <p className="px-4 py-6 text-sm text-[var(--muted-foreground)]">
                No open orders in this 6-week window.
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[1040px] text-sm">
                  <thead>
                    <tr className="bg-[var(--secondary)] text-left">
                      <th className="whitespace-nowrap px-4 py-2 font-medium">Order</th>
                      <th className="whitespace-nowrap px-3 py-2 font-medium">Customer</th>
                      <th className="whitespace-nowrap px-3 py-2 font-medium">Market</th>
                      <th className="whitespace-nowrap px-3 py-2 font-medium">Format</th>
                      <th className="whitespace-nowrap px-3 py-2 text-right font-medium">Quantity</th>
                      <th className="whitespace-nowrap px-3 py-2 text-right font-medium">Value</th>
                      <th className="whitespace-nowrap px-3 py-2 font-medium">Due</th>
                      <th className="whitespace-nowrap px-3 py-2 font-medium">Site</th>
                      <th className="whitespace-nowrap px-3 py-2 font-medium">Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {plan.orders.map((order) => (
                      <tr
                        key={order.orderNo}
                        className={cn(
                          "border-t border-[var(--border)]",
                          (order.status === "Delayed" ||
                            order.status === "Overdue") &&
                            "bg-red-50/60"
                        )}
                      >
                        <td className="whitespace-nowrap px-4 py-2 font-medium">{order.orderNo}</td>
                        <td className="whitespace-nowrap px-3 py-2">{order.customer}</td>
                        <td className="whitespace-nowrap px-3 py-2">{order.market}</td>
                        <td className="whitespace-nowrap px-3 py-2">{order.format}</td>
                        <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums">
                          {formatUnits(order.quantity)}
                        </td>
                        <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums">
                          {formatUsd(order.valueUsd)}
                        </td>
                        <td className="whitespace-nowrap px-3 py-2">
                          {formatForecastDate(order.dueDate)}
                        </td>
                        <td className="whitespace-nowrap px-3 py-2">{order.site}</td>
                        <td className="whitespace-nowrap px-3 py-2">
                          <StatusCell status={order.status} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </TabsContent>

        <TabsContent value="strategic" className="mt-4">
          <p className="mb-3 text-sm text-[var(--muted-foreground)]">
            52-week forecast. Weeks 1–6 are the operating plan. Each later row
            is the year outlook for that week.
          </p>
          {plan.weeks.length === 0 ? (
            <p className="rounded-xl border border-[var(--border)] bg-[var(--card)] px-4 py-6 text-sm text-[var(--muted-foreground)]">
              No forecast weeks are available.
            </p>
          ) : (
            <div className="overflow-x-auto rounded-xl border border-[var(--border)] bg-[var(--card)]">
              <table className="w-full min-w-[1100px] text-sm">
                <thead>
                  <tr className="bg-[var(--secondary)] text-left">
                    <th className="whitespace-nowrap px-3 py-2 font-medium">Week</th>
                    <th className="whitespace-nowrap px-3 py-2 font-medium">Starts</th>
                    <th className="whitespace-nowrap px-3 py-2 text-right font-medium">Demand</th>
                    <th className="whitespace-nowrap px-3 py-2 text-right font-medium">
                      New Jersey
                    </th>
                    <th className="whitespace-nowrap px-3 py-2 text-right font-medium">
                      Massachusetts
                    </th>
                    <th className="whitespace-nowrap px-3 py-2 text-right font-medium">
                      Cambridge
                    </th>
                    <th className="whitespace-nowrap px-3 py-2 text-right font-medium">Planned</th>
                    <th className="whitespace-nowrap px-3 py-2 text-right font-medium">Capacity</th>
                    <th className="whitespace-nowrap px-3 py-2 text-right font-medium">
                      Utilisation
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {Array.from({ length: STRATEGIC_WEEKS }, (_, index) => {
                    const week = index + 1;
                    const summary = plan.weeks[week - 1]!;
                    const plannedFor = (siteId: string) =>
                      plan.siteWeeks.find(
                        (row) => row.siteId === siteId && row.week === week
                      )!.planned;
                    return (
                      <tr
                        key={week}
                        className={cn(
                          "border-t border-[var(--border)]",
                          week <= OPERATING_WEEKS && "bg-[var(--secondary)]/40"
                        )}
                      >
                        <td className="whitespace-nowrap px-3 py-1.5 font-medium tabular-nums">
                          {week}
                        </td>
                        <td className="whitespace-nowrap px-3 py-1.5 text-[var(--muted-foreground)]">
                          {formatForecastDate(summary.weekStart)}
                        </td>
                        <td className="whitespace-nowrap px-3 py-1.5 text-right tabular-nums">
                          {formatUnits(summary.demand)}
                        </td>
                        <td className="whitespace-nowrap px-3 py-1.5 text-right tabular-nums">
                          {formatUnits(plannedFor("new_jersey"))}
                        </td>
                        <td className="whitespace-nowrap px-3 py-1.5 text-right tabular-nums">
                          {formatUnits(plannedFor("massachusetts"))}
                        </td>
                        <td className="whitespace-nowrap px-3 py-1.5 text-right tabular-nums">
                          {formatUnits(plannedFor("cambridge"))}
                        </td>
                        <td className="whitespace-nowrap px-3 py-1.5 text-right tabular-nums">
                          {formatUnits(summary.planned)}
                        </td>
                        <td className="whitespace-nowrap px-3 py-1.5 text-right tabular-nums">
                          {formatUnits(summary.capacity)}
                        </td>
                        <td className="whitespace-nowrap px-3 py-1.5 text-right tabular-nums">
                          {percent(summary.utilisation)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </TabsContent>
      </Tabs>
    </div>
  );
}
