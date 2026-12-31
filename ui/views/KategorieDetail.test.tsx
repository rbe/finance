// id: ADR-0001
// id: ADR-0004
// id: ADR-0017
import { fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { Category, KategorieStats } from "../../shared/kernel/types.ts";
import { openPage } from "../lib/links.ts";
import { fakeServer, renderView, stored, type FakeRoute } from "../testing/renderView.tsx";
import { KategorieDetail } from "./KategorieDetail.tsx";

vi.mock("../lib/links.ts", async (original) => ({
  ...(await original<typeof import("../lib/links.ts")>()),
  openPage: vi.fn(),
}));

const category = (id: string, label: string): Category => ({
  id,
  label,
  icon: "Package",
  budgetCents: 0,
  color: "#22c55e",
});
const CATS = [category("food", "Lebensmittel"), category("other", "Sonstiges")];

const STATS: KategorieStats = {
  months: ["2026-07"],
  month: "2026-07",
  totalAmountCents: -1234,
  totalCount: 1,
  allTimeAmountCents: -5000,
  allTimeCount: 3,
  monthsWithTx: 2,
  avgPerMonthCents: -2500,
  groups: [
    {
      date: "2026-07-14",
      dayLabel: "Di., 14. Juli",
      daySumCents: -1234,
      transactions: [
        { txId: "tx-1", date: "2026-07-14", desc: "REWE", amountCents: -1234, cat: "food" },
      ],
    },
  ],
};

beforeEach(() => {
  vi.mocked(openPage).mockClear();
});

afterEach(() => {
  window.history.replaceState(null, "", "/");
});

function openCategory(id: string, more: Record<string, FakeRoute> = {}) {
  window.history.replaceState(null, "", `/kat?id=${id}`);
  return fakeServer({
    "GET /api/kv/fdv2_cats": () => stored(CATS),
    "GET /api/stats/kategorie": () => STATS,
    ...more,
  });
}

it("shows the figures of the server in English", async () => {
  openCategory("food");
  renderView(<KategorieDetail />, "en");

  expect(await screen.findByText("Jul 2026 · 1 booking")).toBeInTheDocument();
  expect(screen.getByText("Total (all months) · 3 bookings · 2 months")).toBeInTheDocument();
  expect(screen.getByText(/−25,00/)).toBeInTheDocument();
  expect(screen.getByRole("link", { name: "Back to the settings" })).toHaveAttribute(
    "href",
    "settings",
  );
});

it("says what to do when the month has no entry", async () => {
  openCategory("food", { "GET /api/stats/kategorie": () => ({ ...STATS, groups: [] }) });
  renderView(<KategorieDetail />);

  expect(await screen.findByText(/Keine Einträge für diesen Monat/)).toBeInTheDocument();
  expect(screen.getByRole("link", { name: "Zum Haushaltsbuch" })).toHaveAttribute("href", "buch");
});

it("shows why the figures did not load", async () => {
  openCategory("food", {
    "GET /api/stats/kategorie": () => Response.json({ error: "kaputt" }, { status: 500 }),
  });
  renderView(<KategorieDetail />);

  expect(await screen.findByRole("alert")).toHaveTextContent("Nicht geladen: kaputt");
  expect(screen.getByRole("button", { name: "Erneut laden" })).toBeInTheDocument();
});

it("deletes a booking only after the second click", async () => {
  const sent = openCategory("food", { "DELETE /api/tx/2026-07/tx-1": () => ({}) });
  renderView(<KategorieDetail />);

  fireEvent.click(await screen.findByRole("button", { name: "REWE löschen" }));
  fireEvent.click(screen.getByRole("button", { name: "Löschen von REWE bestätigen" }));

  await waitFor(() => expect(sent.filter(({ method }) => method === "DELETE")).toHaveLength(1));
});

async function deleteCategory() {
  fireEvent.click(await screen.findByRole("button", { name: "Lebensmittel löschen" }));
  fireEvent.click(screen.getByRole("button", { name: "Löschen von Lebensmittel bestätigen" }));
}

it("deletes the category with its rules and opens the settings", async () => {
  const sent = openCategory("food", {
    "PUT /api/kv/fdv2_cats": () => ({}),
    "GET /api/kv/fdv2_cat_rules": () => stored([{ cat: "food", kw: ["rewe"] }]),
    "PUT /api/kv/fdv2_cat_rules": () => ({}),
  });
  renderView(<KategorieDetail />);
  await deleteCategory();

  await waitFor(() => expect(openPage).toHaveBeenCalledWith("settings"));
  expect(sent.filter(({ method }) => method === "PUT").map(({ body }) => body)).toEqual([
    stored([CATS[1]]),
    stored([]),
  ]);
});

it("says why the category was not deleted, and stays", async () => {
  openCategory("food", {
    "PUT /api/kv/fdv2_cats": () => Response.json({ error: "voll" }, { status: 500 }),
  });
  renderView(<KategorieDetail />);
  await deleteCategory();

  expect(await screen.findByRole("alert")).toHaveTextContent("Löschen fehlgeschlagen: voll");
  expect(openPage).not.toHaveBeenCalled();
});

it("offers no delete button for the fallback category", async () => {
  openCategory("other");
  renderView(<KategorieDetail />);

  await screen.findByRole("heading", { level: 1, name: "Sonstiges" });
  expect(screen.queryByRole("button", { name: "Sonstiges löschen" })).not.toBeInTheDocument();
});
