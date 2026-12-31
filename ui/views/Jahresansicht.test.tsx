// id: ADR-0001
import { fireEvent, screen } from "@testing-library/react";
import { beforeEach, expect, it } from "vitest";
import type { JahresansichtStats } from "../../shared/kernel/types.ts";
import { fakeServer, renderView, stored } from "../testing/renderView.tsx";
import { Jahresansicht } from "./Jahresansicht.tsx";

const HOME = {
  id: "wohnen",
  label: "Wohnen",
  icon: "Home",
  color: "#60a5fa",
  budgetCents: 1_000,
  keywords: [],
};
const FOOD = { ...HOME, id: "essen", label: "Essen" };

const STATS: JahresansichtStats = {
  years: [2026, 2025],
  year: 2026,
  monthly: [],
  monthlyNonEmpty: [],
  catYear: [
    { catId: "essen", spentCents: 5_000, budgetCents: 12_000, pct: 42, over: false },
    { catId: "wohnen", spentCents: 60_000, budgetCents: 12_000, pct: 100, over: true },
  ],
};

beforeEach(() => window.history.replaceState(null, "", "/jahr?year=2026"));

function serve() {
  return fakeServer({
    "GET /api/stats/jahresansicht": (sent) => ({
      ...STATS,
      year: Number(sent.url.split("year=")[1]),
    }),
    "GET /api/kv/fdv2_cats": () => stored([HOME, FOOD]),
  });
}

it("asks for the chosen year and keeps it in the address", async () => {
  const sent = serve();
  renderView(<Jahresansicht />);

  fireEvent.click(await screen.findByRole("button", { name: "2025" }));

  expect(await screen.findByText("Keine Daten für 2025.")).toBeInTheDocument();
  expect(sent.map(({ url }) => url)).toContain("/api/stats/jahresansicht?year=2025");
  expect(window.location.search).toBe("?year=2025");
});

it("lists the categories largest first and says in words that one is over", async () => {
  serve();
  renderView(<Jahresansicht />, "en");

  expect(await screen.findByText("100 %, over the budget")).toBeInTheDocument();
  const rows = screen.getAllByRole("listitem");
  expect(rows[0]).toHaveTextContent("Wohnen");
  expect(rows[1]).toHaveTextContent("Essen");
});

it("says what to do when the year has no data", async () => {
  fakeServer({
    "GET /api/stats/jahresansicht": () => ({ ...STATS, years: [], catYear: [] }),
    "GET /api/kv/fdv2_cats": () => stored([]),
  });
  renderView(<Jahresansicht />, "en");

  expect(await screen.findByText("No data for 2026.")).toBeInTheDocument();
  expect(screen.getByRole("link", { name: "Go to Import" })).toHaveAttribute("href", "import");
});

it("shows why the page did not load, and loads again", async () => {
  let broken = true;
  fakeServer({
    "GET /api/stats/jahresansicht": () =>
      broken ? Response.json({ error: "Datei unlesbar" }, { status: 500 }) : STATS,
    "GET /api/kv/fdv2_cats": () => stored([]),
  });
  renderView(<Jahresansicht />);

  expect(await screen.findByRole("alert")).toHaveTextContent("Nicht geladen: Datei unlesbar");
  broken = false;
  fireEvent.click(screen.getByRole("button", { name: "Erneut laden" }));
  expect(await screen.findByRole("button", { name: "2025" })).toBeInTheDocument();
});
