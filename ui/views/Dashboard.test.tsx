// id: ADR-0001
// id: ADR-0014
import { fireEvent, screen, waitFor } from "@testing-library/react";
import { expect, it } from "vitest";
import { fmtCents } from "../../shared/kernel/format.ts";
import type { DashboardStats } from "../../shared/kernel/types.ts";
import { fakeServer, renderView, stored } from "../testing/renderView.tsx";
import { Dashboard } from "./Dashboard.tsx";

const NO_BOOKINGS: DashboardStats = {
  months: [],
  incomeCents: 0,
  expenseCents: 0,
  balanceCents: 0,
  saveRate: 0,
  byCat: [],
  trend: [],
  budgetStatus: [],
  totalBudgetCents: 0,
  neutralInCents: 0,
  neutralOutCents: 0,
  expected: [],
  expectedIncomeCents: 0,
  expectedExpenseCents: 0,
  deduplicatedCount: 0,
};

const EIGHT_MONTHS = [11, 10, 9, 8, 7, 6, 5, 4].map((m) => `2026-${String(m).padStart(2, "0")}`);

const HOME = {
  id: "wohnen",
  label: "Wohnen",
  icon: "Home",
  color: "#60a5fa",
  budgetCents: 50_000,
  keywords: [],
};

function expected(ruleId: string, amountCents: number) {
  return {
    ruleId,
    label: ruleId,
    cat: "wohnen",
    amountCents,
    expectedDate: "2026-11-28",
    logicalMonth: "2026-11",
  };
}

function serveStats(stats: Partial<DashboardStats>) {
  return fakeServer({
    "GET /api/stats/dashboard": () => ({ ...NO_BOOKINGS, ...stats }),
    "GET /api/kv/fdv2_cats": () => stored([HOME]),
  });
}

it("opens the oldest month that the server names", async () => {
  const sent = serveStats({ months: EIGHT_MONTHS });
  renderView(<Dashboard />);

  fireEvent.click(await screen.findByRole("button", { name: "Monat: November 2026" }));
  fireEvent.click(screen.getByRole("button", { name: "April 2026" }));

  expect(await screen.findByRole("button", { name: "Monat: April 2026" })).toHaveFocus();
  expect(sent.map(({ url }) => url)).toContain("/api/stats/dashboard?month=2026-04");
});

it("shows expected payments on their own line, apart from the booked totals", async () => {
  serveStats({
    months: ["2026-11"],
    expected: [expected("Gehalt", 250_000), expected("Miete", -8_000)],
    expectedIncomeCents: 250_000,
    expectedExpenseCents: -8_000,
  });
  renderView(<Dashboard />);

  const line = await screen.findByText(/Erwartet, noch nicht gebucht/);
  expect(line).toHaveTextContent(fmtCents(250_000, true).replace(/\s/g, " "));
  expect(line).toHaveTextContent(fmtCents(-8_000, true).replace(/\s/g, " "));
});

it("says in words that a budget is used up", async () => {
  serveStats({
    months: ["2026-11"],
    budgetStatus: [
      { catId: "wohnen", spentCents: 60_000, budgetCents: 50_000, pct: 100, over: true },
    ],
  });
  renderView(<Dashboard />, "en");

  expect(await screen.findByText("100 %, over the budget")).toBeInTheDocument();
});

it("leads to the import when there is no booking", async () => {
  serveStats({});
  renderView(<Dashboard />, "en");

  expect(await screen.findByRole("link", { name: "Go to Import" })).toHaveAttribute(
    "href",
    "import",
  );
});

it("shows why the page did not load, and loads again", async () => {
  let broken = true;
  fakeServer({
    "GET /api/stats/dashboard": () =>
      broken ? Response.json({ error: "Datei unlesbar" }, { status: 500 }) : NO_BOOKINGS,
    "GET /api/kv/fdv2_cats": () => stored([]),
  });
  renderView(<Dashboard />);

  expect(await screen.findByRole("alert")).toHaveTextContent("Nicht geladen: Datei unlesbar");
  broken = false;
  fireEvent.click(screen.getByRole("button", { name: "Erneut laden" }));
  expect(await screen.findByText(/Noch keine Buchungen/)).toBeInTheDocument();
});

// id: ADR-2026-12-31-z99
it("says that the categories did not load, and loads them again", async () => {
  let broken = true;
  fakeServer({
    "GET /api/stats/dashboard": () => NO_BOOKINGS,
    "GET /api/kv/fdv2_cats": () =>
      broken ? Response.json({ error: "Datei unlesbar" }, { status: 500 }) : stored([]),
  });
  renderView(<Dashboard />);

  expect(await screen.findByRole("alert")).toHaveTextContent(
    "Kategorien nicht geladen: Datei unlesbar",
  );
  broken = false;
  fireEvent.click(screen.getByRole("button", { name: "Kategorien erneut laden" }));
  await waitFor(() => expect(screen.queryByRole("alert")).not.toBeInTheDocument());
});
