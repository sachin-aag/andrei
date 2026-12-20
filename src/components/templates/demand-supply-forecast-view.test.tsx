// @vitest-environment jsdom

import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { DemandSupplyForecastView } from "@/components/templates/demand-supply-forecast-view";
import { buildDemandSupplyForecast } from "@/lib/supply-chain/demand-supply-forecast";

describe("DemandSupplyForecastView", () => {
  it("shows the 6-week operating plan and switches to the 52-week forecast", async () => {
    const user = userEvent.setup();
    render(<DemandSupplyForecastView plan={buildDemandSupplyForecast()} />);

    expect(
      screen.getByRole("heading", { name: /demand & supply forecasting/i })
    ).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /download excel/i })).toHaveAttribute(
      "href",
      "/api/templates/demand-supply-forecast"
    );
    expect(screen.getByText(/New Jersey, United States/)).toBeInTheDocument();
    expect(screen.getByText(/Cambridge, United Kingdom/)).toBeInTheDocument();
    expect(screen.getByText("SO-2401")).toBeInTheDocument();
    expect(screen.getAllByText("Overdue").length).toBeGreaterThan(0);
    expect(screen.getAllByText("1,200,000")[0]?.closest("td")).toHaveClass(
      "whitespace-nowrap"
    );
    expect(screen.getByText("SO-2401").closest("td")).toHaveClass(
      "whitespace-nowrap"
    );

    await user.click(screen.getByRole("tab", { name: /52-week forecast/i }));
    expect(
      screen.getByText(/weeks 1–6 are the operating plan/i)
    ).toBeInTheDocument();
    expect(screen.getByRole("cell", { name: "52" })).toBeInTheDocument();
  });
});
