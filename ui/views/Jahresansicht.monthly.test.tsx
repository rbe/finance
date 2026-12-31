// id: ADR-0001
import { screen, within } from "@testing-library/react";
import { beforeEach, expect, it } from "vitest";
import { MONTHS_DE } from "../../shared/kernel/format.ts";
import type { JahresansichtStats, JahresMonthRow } from "../../shared/kernel/types.ts";
import { fakeServer, renderView, stored } from "../testing/renderView.tsx";
import { Jahresansicht } from "./Jahresansicht.tsx";

// The server decides which months count. The answers here disagree with
// `txCount > 0` on purpose, so the tests pass only when the page shows the
// list of the server and computes none.

const CATS = [
  {
    id: "other",
    label: "Sonstiges",
    icon: "Package",
    budgetCents: 0,
    color: "#22c55e",
    keywords: [],
  },
];

function monthRow(i: number, txCount: number): JahresMonthRow {
  return {
    month: `2026-${String(i + 1).padStart(2, "0")}`,
    label: MONTHS_DE[i],
    incomeCents: txCount > 0 ? 100_000 : 0,
    expenseCents: txCount > 0 ? 40_000 : 0,
    saldoCents: txCount > 0 ? 60_000 : 0,
    txCount,
    kumuliertCents: txCount > 0 ? 60_000 : 0,
  };
}

/** Twelve calendar months; February and March hold transactions. */
const MONTHLY = Array.from({ length: 12 }, (_, i) => monthRow(i, i === 1 || i === 2 ? 3 : 0));

function serveYear(monthlyNonEmpty: JahresMonthRow[]) {
  const stats: JahresansichtStats = {
    years: [2026],
    year: 2026,
    monthly: MONTHLY,
    monthlyNonEmpty,
    catYear: [],
  };
  fakeServer({
    "GET /api/stats/jahresansicht": () => stats,
    "GET /api/kv/fdv2_cats": () => stored(CATS),
  });
}

/** The years are chips of the answer, so the chip shows that the answer is in. */
const answerLanded = () => screen.findByRole("button", { name: "2026" });

beforeEach(() => window.history.replaceState(null, "", "/jahr?year=2026"));

it("shows exactly the months in monthlyNonEmpty, not its own txCount filter", async () => {
  serveYear([MONTHLY[1]]);
  renderView(<Jahresansicht />);

  await answerLanded();
  const table = screen.getByRole("table", { name: "Monate" });
  const months = within(table).getAllByRole("rowheader");
  expect(months.map((cell) => cell.textContent)).toEqual(["Feb"]);
});

it("shows the empty state when the server reports no months with transactions", async () => {
  serveYear([]);
  renderView(<Jahresansicht />);

  await answerLanded();
  expect(screen.queryByRole("table", { name: "Monate" })).not.toBeInTheDocument();
  expect(screen.getByText("Keine Daten für 2026.")).toBeInTheDocument();
});
