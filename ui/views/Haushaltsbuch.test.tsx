// id: ADR-0001
// id: ADR-0004
// id: ADR-0014
// id: ADR-0017
import { fireEvent, screen, waitFor } from "@testing-library/react";
import { expect, it } from "vitest";
import type { Category, TransactionsStats } from "../../shared/kernel/types.ts";
import { fakeServer, renderView, stored, type FakeRoute } from "../testing/renderView.tsx";
import { Haushaltsbuch } from "./Haushaltsbuch.tsx";

const CATS: Category[] = [
  { id: "food", label: "Lebensmittel", icon: "ShoppingCart", budgetCents: 0, color: "#22c55e" },
  { id: "home", label: "Wohnen", icon: "Home", budgetCents: 0, color: "#60a5fa" },
];

const NOTHING: TransactionsStats = {
  months: [],
  month: "",
  totalCount: 0,
  totalSumCents: 0,
  neutralInCents: 0,
  neutralOutCents: 0,
  groups: [],
  expected: [],
  deduplicatedCount: 0,
};

const ONE_ROW: TransactionsStats = {
  ...NOTHING,
  months: ["2026-07"],
  month: "2026-07",
  totalCount: 1,
  totalSumCents: -1234,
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

function serve(stats: TransactionsStats, more: Record<string, FakeRoute> = {}) {
  return fakeServer({
    "GET /api/stats/transactions": () => stats,
    "GET /api/kv/fdv2_cats": () => stored(CATS),
    "GET /api/kv/fdv2_cat_rules": () => stored([{ cat: "food", kw: ["rewe"] }]),
    ...more,
  });
}

it("shows the month in English", async () => {
  serve(ONE_ROW);
  renderView(<Haushaltsbuch />, "en");

  expect(await screen.findByRole("heading", { name: /1 entry · Jul 2026/ })).toBeInTheDocument();
  expect(screen.getByRole("heading", { name: /Tue 14\.07\.2026/ })).toBeInTheDocument();
  expect(screen.getByRole("button", { name: /^Show details of REWE, −12,34/ })).toBeInTheDocument();
});

it("says what to do when there is no entry", async () => {
  serve(NOTHING);
  renderView(<Haushaltsbuch />);

  expect(await screen.findByText(/Keine Einträge für diesen Monat/)).toBeInTheDocument();
  expect(screen.getByRole("link", { name: "Zum Import" })).toHaveAttribute("href", "import");
});

it("shows why the page did not load, and loads again", async () => {
  let broken = true;
  fakeServer({
    "GET /api/stats/transactions": () =>
      broken ? Response.json({ error: "Datei unlesbar" }, { status: 500 }) : NOTHING,
    "GET /api/kv/fdv2_cats": () => stored(CATS),
  });
  renderView(<Haushaltsbuch />);

  expect(await screen.findByRole("alert")).toHaveTextContent("Nicht geladen: Datei unlesbar");
  broken = false;
  fireEvent.click(screen.getByRole("button", { name: "Erneut laden" }));
  expect(await screen.findByText(/Keine Einträge/)).toBeInTheDocument();
});

it("asks the server for the chosen kind, category, and search text", async () => {
  const sent = serve(ONE_ROW);
  renderView(<Haushaltsbuch />);
  await screen.findByRole("option", { name: "Wohnen" });

  fireEvent.click(screen.getByRole("button", { name: "Ausgaben" }));
  fireEvent.change(screen.getByLabelText("Kategorie filtern"), { target: { value: "home" } });
  fireEvent.change(screen.getByLabelText("Buchungen durchsuchen"), { target: { value: "re" } });

  await waitFor(() =>
    expect(sent.map(({ url }) => url)).toContain(
      "/api/stats/transactions?type=expense&cat=home&q=re",
    ),
  );
});

it("lists expected payments and hidden duplicates apart", async () => {
  serve({
    ...ONE_ROW,
    deduplicatedCount: 2,
    expected: [
      {
        ruleId: "r1",
        label: "Miete",
        cat: "home",
        amountCents: -80_000,
        expectedDate: "2026-07-28",
        logicalMonth: "2026-07",
      },
    ],
  });
  renderView(<Haushaltsbuch />);

  expect(await screen.findByText(/Miete \(erwartet\)/)).toHaveTextContent("−800,00");
  expect(screen.getByTitle("Erwartet am 28.07.2026")).toBeInTheDocument();
  expect(screen.getByText("2 doppelte ausgeblendet (wiederkehrende Buchung)")).toBeInTheDocument();
});

it("opens the details of a row", async () => {
  serve(ONE_ROW);
  renderView(<Haushaltsbuch />);

  fireEvent.click(await screen.findByRole("button", { name: /Details zu REWE.*einblenden/ }));
  expect(screen.getByRole("button", { name: /Details zu REWE.*ausblenden/ })).toHaveAttribute(
    "aria-expanded",
    "true",
  );
});

it("deletes a booking only after the second click", async () => {
  const sent = serve(ONE_ROW, { "DELETE /api/tx/2026-07/tx-1": () => ({}) });
  renderView(<Haushaltsbuch />);

  fireEvent.click(await screen.findByRole("button", { name: "REWE löschen" }));
  expect(sent.filter(({ method }) => method === "DELETE")).toEqual([]);
  fireEvent.click(screen.getByRole("button", { name: "Löschen von REWE bestätigen" }));

  await waitFor(() => expect(sent.filter(({ method }) => method === "DELETE")).toHaveLength(1));
});

it("says why a booking was not deleted", async () => {
  serve(ONE_ROW, {
    "DELETE /api/tx/2026-07/tx-1": () => Response.json({ error: "gesperrt" }, { status: 500 }),
  });
  renderView(<Haushaltsbuch />);

  fireEvent.click(await screen.findByRole("button", { name: "REWE löschen" }));
  fireEvent.click(screen.getByRole("button", { name: "Löschen von REWE bestätigen" }));

  expect(await screen.findByRole("alert")).toHaveTextContent("Löschen fehlgeschlagen: gesperrt");
});

async function openDialog() {
  const opener = await screen.findByRole("button", { name: "Kategorie von REWE ändern" });
  opener.focus();
  fireEvent.click(opener);
  return opener;
}

it("gives a booking another category and keeps the keyword for later", async () => {
  const sent = serve(ONE_ROW, {
    "PATCH /api/tx/2026-07/meta/tx-1": () => ({}),
    "PUT /api/kv/fdv2_cat_rules": () => ({}),
  });
  renderView(<Haushaltsbuch />);
  const opener = await openDialog();

  expect(await screen.findByText("Lebensmittel · rewe")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Wohnen" }));
  fireEvent.change(screen.getByLabelText("Keyword für künftige Buchungen"), {
    target: { value: " Markt " },
  });
  fireEvent.click(screen.getByRole("button", { name: "Speichern" }));

  await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  expect(opener).toHaveFocus();
  expect(sent.find(({ method }) => method === "PATCH")?.body).toEqual({ catOverride: "home" });
  expect(sent.find(({ method }) => method === "PUT")?.body).toEqual(
    stored([
      { cat: "food", kw: ["rewe"] },
      { cat: "home", kw: ["markt"] },
    ]),
  );
});

it("keeps the dialog open and says why when the category was not saved", async () => {
  serve(ONE_ROW);
  renderView(<Haushaltsbuch />);
  await openDialog();

  fireEvent.click(screen.getByRole("button", { name: "Speichern" }));

  expect(await screen.findByRole("alert")).toHaveTextContent("Speichern fehlgeschlagen");
  expect(screen.getByRole("dialog")).toBeInTheDocument();
});

it("says so when the keyword rules do not load", async () => {
  serve(ONE_ROW, {
    "GET /api/kv/fdv2_cat_rules": () => Response.json({ error: "kaputt" }, { status: 500 }),
  });
  renderView(<Haushaltsbuch />);
  await openDialog();

  expect(await screen.findByRole("alert")).toHaveTextContent("Laden fehlgeschlagen: kaputt");
  expect(screen.queryByText(/Kein Keyword-Treffer/)).not.toBeInTheDocument();
});
