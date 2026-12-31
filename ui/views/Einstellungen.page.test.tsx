// id: ADR-0001
// id: ADR-0004
import { fireEvent, screen } from "@testing-library/react";
import { expect, it } from "vitest";
import type { Category } from "../../shared/kernel/types.ts";
import { fakeServer, renderView, stored } from "../testing/renderView.tsx";
import { Einstellungen } from "./Einstellungen.tsx";

const HOME: Category = {
  id: "wohnen",
  label: "Wohnen",
  icon: "Home",
  color: "#60a5fa",
  budgetCents: 50_000,
};

function serve(cats: Category[]) {
  return fakeServer({
    "GET /api/kv/fdv2_cats": () => stored(cats),
    "GET /api/kv/fdv2_cat_rules": () => stored(cats.map((c) => ({ cat: c.id, kw: [] }))),
    "GET /api/stats/dashboard": () => ({
      budgetStatus: [{ catId: "wohnen", pct: 100, over: true }],
      totalBudgetCents: 50_000,
    }),
  });
}

it("speaks English, with names for icons, colours, and the link of a category", async () => {
  serve([HOME]);
  renderView(<Einstellungen />, "en");

  expect(await screen.findByRole("link", { name: "Show Wohnen" })).toHaveAttribute(
    "href",
    "kat?id=wohnen",
  );
  expect(await screen.findByText("over the budget")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Edit Wohnen" }));
  expect(screen.getByRole("button", { name: "Icon house" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  expect(screen.getByRole("button", { name: "Colour blue" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
});

it("says how to add the first category", async () => {
  serve([]);
  renderView(<Einstellungen />);

  expect(await screen.findByText(/Noch keine Kategorie/)).toBeInTheDocument();
});

it("shows why the categories did not load, offers no write, and loads again", async () => {
  let broken = true;
  const sent = fakeServer({
    "GET /api/kv/fdv2_cats": () =>
      broken ? Response.json({ error: "Datei unlesbar" }, { status: 500 }) : stored([HOME]),
  });
  renderView(<Einstellungen />);

  expect(await screen.findByRole("alert")).toHaveTextContent("Nicht geladen: Datei unlesbar");
  expect(screen.queryByRole("button", { name: "+ Neue Kategorie" })).not.toBeInTheDocument();
  expect(sent.filter((r) => r.method !== "GET")).toEqual([]);
  broken = false;
  fireEvent.click(screen.getByRole("button", { name: "Erneut laden" }));
  expect(await screen.findByRole("button", { name: "+ Neue Kategorie" })).toBeInTheDocument();
});
