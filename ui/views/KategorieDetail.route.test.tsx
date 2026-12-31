// id: ADR-0001
import { screen } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import type { Category, KategorieStats } from "../../shared/kernel/types.ts";
import { fakeServer, renderView, stored } from "../testing/renderView.tsx";
import { KategorieDetail } from "./KategorieDetail.tsx";

// The category comes from the address, so that a reload or a link shows it.

const CATS: Category[] = [
  { id: "food", label: "Lebensmittel", icon: "ShoppingCart", budgetCents: 40000, color: "#22c55e" },
];

const STATS: KategorieStats = {
  months: ["2026-07"],
  month: "2026-07",
  totalAmountCents: -1234,
  totalCount: 1,
  allTimeAmountCents: -1234,
  allTimeCount: 1,
  monthsWithTx: 1,
  avgPerMonthCents: -1234,
  groups: [],
};

function openAt(address: string) {
  window.history.replaceState(null, "", address);
  const sent = fakeServer({
    "GET /api/kv/fdv2_cats": () => stored(CATS),
    "GET /api/stats/kategorie": () => STATS,
  });
  return { sent, view: renderView(<KategorieDetail />) };
}

const heading = () => screen.findByRole("heading", { level: 1, name: "Lebensmittel" });

afterEach(() => {
  window.history.replaceState(null, "", "/");
});

it("resolves the category from the query on a cold mount", async () => {
  const { sent } = openAt("/kat?id=food");

  expect(await heading()).toBeInTheDocument();
  await screen.findByText(/Gesamt \(alle Monate\)/);
  expect(sent.map(({ url }) => url)).toContain("/api/stats/kategorie?cat=food");
});

it("still resolves after a remount", async () => {
  const { view } = openAt("/kat?id=food");
  expect(await heading()).toBeInTheDocument();

  view.unmount();
  openAt("/kat?id=food");
  expect(await heading()).toBeInTheDocument();
  expect(screen.queryByText("Keine Kategorie ausgewählt.")).not.toBeInTheDocument();
});

it("says that no category is selected, with a link to the settings", async () => {
  openAt("/kat");

  expect(await screen.findByText("Keine Kategorie ausgewählt.")).toBeInTheDocument();
  expect(screen.getByRole("link", { name: "Zu den Einstellungen" })).toHaveAttribute(
    "href",
    "settings",
  );
});

it("says that an unknown category is not found", async () => {
  openAt("/kat?id=gone");

  expect(await screen.findByText("Kategorie nicht gefunden.")).toBeInTheDocument();
});
