// id: ADR-0017 ADR-2027-01-01-n4s
import { fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { localDateKey } from "../../shared/kernel/dateKey.ts";
import type { Category, TransactionsStats } from "../../shared/kernel/types.ts";
import { fakeServer, renderView, stored } from "../testing/renderView.tsx";
import { Haushaltsbuch } from "./Haushaltsbuch.tsx";

// The date of a new entry was once a fixed value, so an entry with an untouched
// date went to a month in the past.

const CATS: Category[] = [
  { id: "food", label: "Lebensmittel", icon: "ShoppingCart", budgetCents: 40000, color: "#22c55e" },
];

const STATS: TransactionsStats = {
  months: ["2026-09"],
  month: "2026-09",
  totalCount: 0,
  totalSumCents: 0,
  neutralInCents: 0,
  neutralOutCents: 0,
  groups: [],
  expected: [],
  deduplicatedCount: 0,
};

/** The fixed id of a new entry. */
const NEW_ID = "manual_1000_i";

beforeEach(() => {
  vi.spyOn(Date, "now").mockReturnValue(1000);
  vi.spyOn(Math, "random").mockReturnValue(0.5);
});

afterEach(() => {
  vi.restoreAllMocks();
});

function serve(...months: string[]) {
  return fakeServer({
    "GET /api/stats/transactions": () => STATS,
    "GET /api/kv/fdv2_cats": () => stored(CATS),
    ...Object.fromEntries(
      months.flatMap((month) => [
        [`POST /api/tx/${month}`, () => ({})],
        [`PATCH /api/tx/${month}/meta/${NEW_ID}`, () => ({})],
      ]),
    ),
  });
}

async function openForm() {
  fireEvent.click(await screen.findByRole("button", { name: "+ Eintrag" }));
  await screen.findByRole("option", { name: "Lebensmittel", selected: true });
}

const dateField = () => screen.getByLabelText<HTMLInputElement>("Datum");

function enter(desc: string, amount: string) {
  fireEvent.change(screen.getByLabelText("Beschreibung"), { target: { value: desc } });
  fireEvent.change(screen.getByLabelText("Betrag (€)"), { target: { value: amount } });
  fireEvent.click(screen.getByRole("button", { name: "Buchung anlegen" }));
}

const posts = (sent: ReturnType<typeof fakeServer>) =>
  sent.filter(({ method }) => method === "POST");

it("opens the form on today's local date", async () => {
  serve();
  renderView(<Haushaltsbuch />);

  await openForm();
  expect(dateField().value).toBe(localDateKey());
});

it("writes the new transaction to today's month file, with its category", async () => {
  const month = localDateKey().slice(0, 7);
  const sent = serve(month);
  renderView(<Haushaltsbuch />);

  await openForm();
  enter("REWE", "12,34");

  await waitFor(() => expect(screen.queryByLabelText("Datum")).not.toBeInTheDocument());
  expect(posts(sent)).toEqual([
    {
      method: "POST",
      url: `/api/tx/${month}`,
      body: { txId: NEW_ID, date: localDateKey(), desc: "REWE", amountCents: -1234 },
    },
  ]);
  expect(sent.find(({ method }) => method === "PATCH")?.body).toEqual({ catOverride: "food" });
});

it("resets to today after an add, not back to a frozen default", async () => {
  const sent = serve("2025-01");
  renderView(<Haushaltsbuch />);

  await openForm();
  fireEvent.change(dateField(), { target: { value: "2025-01-05" } });
  enter("Altlast", "1,00");

  await waitFor(() => expect(screen.queryByLabelText("Datum")).not.toBeInTheDocument());
  expect(posts(sent)[0].url).toBe("/api/tx/2025-01");
  await openForm();
  expect(dateField().value).toBe(localDateKey());
});

it("sends nothing without a description or an amount", async () => {
  const sent = serve();
  renderView(<Haushaltsbuch />);

  await openForm();
  enter("", "1,00");
  enter("REWE", "");

  expect(posts(sent)).toEqual([]);
});

it("keeps the form filled and says why when the save fails", async () => {
  serve();
  renderView(<Haushaltsbuch />);

  await openForm();
  enter("REWE", "1,00");

  expect(await screen.findByRole("alert")).toHaveTextContent(
    "Speichern fehlgeschlagen: Unbekannte Route",
  );
  expect(screen.getByLabelText("Beschreibung")).toHaveValue("REWE");
});
