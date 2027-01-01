// id: ADR-0001 ADR-0004 ADR-0014 ADR-0017 ADR-2027-01-01-n4s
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

const chooseHome = () => fireEvent.click(screen.getByRole("button", { name: "Wohnen" }));
const typeKeyword = (value: string) =>
  fireEvent.change(screen.getByLabelText("Keyword für künftige Buchungen"), {
    target: { value },
  });
const done = () => fireEvent.click(screen.getByRole("button", { name: "Fertig" }));
const methods = (sent: ReturnType<typeof serve>, method: string) =>
  sent.filter((one) => one.method === method);

it("stores the chosen category at once", async () => {
  const sent = serve(ONE_ROW, { "PATCH /api/tx/2026-07/meta/tx-1": () => ({}) });
  renderView(<Haushaltsbuch />);
  const opener = await openDialog();

  expect(await screen.findByText("Lebensmittel · rewe")).toBeInTheDocument();
  chooseHome();

  expect(await screen.findByText("Gespeichert.")).toBeInTheDocument();
  expect(methods(sent, "PATCH").map(({ body }) => body)).toEqual([{ catOverride: "home" }]);
  expect(methods(sent, "PUT")).toEqual([]);
  done();
  await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  expect(opener).toHaveFocus();
});

it("adds a keyword only with its own button", async () => {
  const sent = serve(ONE_ROW, {
    "PATCH /api/tx/2026-07/meta/tx-1": () => ({}),
    "PUT /api/kv/fdv2_cat_rules": () => ({}),
  });
  renderView(<Haushaltsbuch />);
  await openDialog();
  const add = screen.getByRole("button", { name: "Keyword hinzufügen" });
  expect(add).toBeDisabled();

  chooseHome();
  typeKeyword(" Markt ");
  fireEvent.click(add);

  expect(await screen.findByText("Keyword hinzugefügt.")).toBeInTheDocument();
  expect(methods(sent, "PUT")[0].body).toEqual(
    stored([
      { cat: "food", kw: ["rewe"] },
      { cat: "home", kw: ["markt"] },
    ]),
  );
  expect(sent.filter((one) => one.method !== "GET").map(({ method }) => method)).toEqual([
    "PATCH",
    "PUT",
  ]);
});

it("keeps the keyword that the owner typed while the one before it was added", async () => {
  let end: ((answer: object) => void) | undefined;
  serve(ONE_ROW, {
    "PUT /api/kv/fdv2_cat_rules": () => new Promise((resolve) => (end = resolve)),
  });
  renderView(<Haushaltsbuch />);
  await openDialog();
  typeKeyword("markt");
  fireEvent.click(screen.getByRole("button", { name: "Keyword hinzufügen" }));
  await waitFor(() => expect(end).toBeDefined());
  typeKeyword("kiosk");
  end?.({});

  await waitFor(() =>
    expect(screen.getByRole("button", { name: "Keyword hinzufügen" })).toBeEnabled(),
  );
  expect(screen.getByLabelText("Keyword für künftige Buchungen")).toHaveValue("kiosk");
});

it("says that the category already has the keyword, and sends nothing", async () => {
  const sent = serve(ONE_ROW);
  renderView(<Haushaltsbuch />);
  await openDialog();
  typeKeyword("rewe");
  fireEvent.click(screen.getByRole("button", { name: "Keyword hinzufügen" }));

  expect(await screen.findByText("Die Kategorie hat dieses Keyword schon.")).toBeInTheDocument();
  expect(methods(sent, "PUT")).toEqual([]);
});

it("keeps the keyword and says why when it was not added", async () => {
  serve(ONE_ROW, {
    "PUT /api/kv/fdv2_cat_rules": () => Response.json({ error: "Platte voll" }, { status: 500 }),
  });
  renderView(<Haushaltsbuch />);
  await openDialog();

  typeKeyword("markt");
  fireEvent.click(screen.getByRole("button", { name: "Keyword hinzufügen" }));

  expect(await screen.findByRole("alert")).toHaveTextContent(
    "Keyword nicht hinzugefügt: Platte voll",
  );
  expect(screen.getAllByRole("alert")).toHaveLength(1);
  expect(screen.getByLabelText("Keyword für künftige Buchungen")).toHaveValue("markt");
});

it("keeps the dialog open after a failed write, and closes without the change", async () => {
  serve(ONE_ROW);
  renderView(<Haushaltsbuch />);
  await openDialog();
  await screen.findByRole("button", { name: "Wohnen" });

  chooseHome();

  expect(await screen.findByRole("alert")).toHaveTextContent("Speichern fehlgeschlagen");
  expect(screen.getAllByRole("alert")).toHaveLength(1);
  fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
  expect(screen.getByRole("dialog")).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Wohnen" })).toHaveAttribute("aria-pressed", "true");
  fireEvent.click(await screen.findByRole("button", { name: "Ohne Speichern schließen" }));
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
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
