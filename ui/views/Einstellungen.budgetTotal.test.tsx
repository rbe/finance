// id: ADR-0001
import { screen } from "@testing-library/react";
import { expect, it } from "vitest";
import type { Category } from "../../shared/kernel/types.ts";
import { fakeServer, renderView, stored } from "../testing/renderView.tsx";
import { Einstellungen } from "./Einstellungen.tsx";

// The total comes from the server. The stub makes it disagree with the sum of
// the list, so that a page that adds up itself fails.

const CATS: Category[] = [
  { id: "a", label: "Kategorie A", icon: "Package", budgetCents: 40_000, color: "#22c55e" },
  { id: "b", label: "Kategorie B", icon: "Package", budgetCents: 60_000, color: "#22c55e" },
];

it("shows the total budget of the server, not a sum over the list", async () => {
  fakeServer({
    "GET /api/kv/fdv2_cats": () => stored(CATS),
    "GET /api/kv/fdv2_cat_rules": () => stored(CATS.map((c) => ({ cat: c.id, kw: [c.id] }))),
    "GET /api/stats/dashboard": () => ({ budgetStatus: [], totalBudgetCents: 12_345 }),
  });
  renderView(<Einstellungen />);

  const total = await screen.findByText(/Gesamtbudget/);
  expect(total).toHaveTextContent("123,45");
  expect(total).not.toHaveTextContent("1.000,00");
  expect(total).toHaveTextContent("2 Kategorien konfiguriert");
});
