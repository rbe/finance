// id: ADR-0001 ADR-0014 ADR-0017 ADR-2027-01-01-n4s
import { fireEvent, screen, waitFor } from "@testing-library/react";
import { expect, it } from "vitest";
import type { Category, TransactionsStats, TxRow } from "../../shared/kernel/types.ts";
import { fakeServer, renderView, stored } from "../testing/renderView.tsx";
import { Haushaltsbuch } from "./Haushaltsbuch.tsx";

const CATS: Category[] = [
  { id: "food", label: "Lebensmittel", icon: "ShoppingCart", budgetCents: 0, color: "#22c55e" },
];

const row = (txId: string, desc: string, extra: Partial<TxRow> = {}): TxRow => ({
  txId,
  date: "2026-07-14",
  desc,
  amountCents: -100,
  cat: "food",
  ...extra,
});

function statsOf(rows: TxRow[]): TransactionsStats {
  return {
    months: ["2026-07"],
    month: "2026-07",
    totalCount: rows.length,
    totalSumCents: -100,
    neutralInCents: 0,
    neutralOutCents: 0,
    groups: rows.length
      ? [{ date: "2026-07-14", dayLabel: "Di., 14. Juli", daySumCents: -100, transactions: rows }]
      : [],
    expected: [],
    deduplicatedCount: 1,
  };
}

function serve(initial: TxRow[]) {
  let rows = initial;
  const remove = (id: string) => () => {
    rows = rows.filter((one) => one.txId !== id);
    return {};
  };
  return fakeServer({
    "GET /api/stats/transactions": () => statsOf(rows),
    "GET /api/kv/fdv2_cats": () => stored(CATS),
    "DELETE /api/tx/2026-07/a": remove("a"),
    "DELETE /api/tx/2026-07/b": remove("b"),
  });
}

const openForm = async () => {
  fireEvent.click(await screen.findByRole("button", { name: "+ Eintrag" }));
};
const create = () => fireEvent.click(screen.getByRole("button", { name: "Buchung anlegen" }));

it("marks each invalid field of a new entry, focuses the first, and sends nothing", async () => {
  const sent = serve([]);
  renderView(<Haushaltsbuch />);
  await openForm();
  fireEvent.change(screen.getByLabelText("Betrag (€)"), { target: { value: "abc" } });

  create();

  const desc = screen.getByLabelText("Beschreibung");
  expect(desc).toHaveFocus();
  expect(desc).toHaveAttribute("aria-invalid", "true");
  expect(desc).toHaveAccessibleDescription("Gib eine Beschreibung ein.");
  expect(screen.getByLabelText("Betrag (€)")).toHaveAccessibleDescription(
    "Gib einen Betrag ein, z.B. 12,50.",
  );
  expect(sent.filter((r) => r.method !== "GET")).toEqual([]);

  fireEvent.change(desc, { target: { value: "Markt" } });
  create();
  expect(screen.getByLabelText("Betrag (€)")).toHaveFocus();
});

it("returns the focus to the opening button after a new entry", async () => {
  const sent = fakeServer({
    "GET /api/stats/transactions": () => statsOf([]),
    "GET /api/kv/fdv2_cats": () => stored([]),
    "POST /api/tx/2026-07": () => ({}),
  });
  renderView(<Haushaltsbuch />);
  await openForm();
  fireEvent.change(screen.getByLabelText("Datum"), { target: { value: "2026-07-14" } });
  fireEvent.change(screen.getByLabelText("Beschreibung"), { target: { value: "Markt" } });
  fireEvent.change(screen.getByLabelText("Betrag (€)"), { target: { value: "1,00" } });

  create();

  await waitFor(() => expect(screen.getByRole("button", { name: "+ Eintrag" })).toHaveFocus());
  expect(sent.filter((r) => r.method === "POST")).toHaveLength(1);
});

it("closes the new entry with Abbrechen and sends nothing", async () => {
  const sent = serve([]);
  renderView(<Haushaltsbuch />);
  await openForm();

  fireEvent.click(screen.getByRole("button", { name: "Abbrechen" }));

  expect(screen.queryByLabelText("Beschreibung")).not.toBeInTheDocument();
  expect(screen.getByRole("button", { name: "+ Eintrag" })).toHaveFocus();
  expect(sent.filter((r) => r.method !== "GET")).toEqual([]);
});

async function deleteRow(name: string) {
  fireEvent.click(await screen.findByRole("button", { name: `${name} löschen` }));
  fireEvent.click(screen.getByRole("button", { name: `Löschen von ${name} bestätigen` }));
}

it("moves the focus to the next row after a delete, else to the heading", async () => {
  serve([row("a", "Markt"), row("b", "Kiosk")]);
  renderView(<Haushaltsbuch />);

  await deleteRow("Markt");
  await waitFor(() =>
    expect(screen.getByRole("button", { name: /Details zu Kiosk/ })).toHaveFocus(),
  );

  await deleteRow("Kiosk");
  await waitFor(() => expect(screen.getByRole("heading", { name: /0 Einträge/ })).toHaveFocus());
});

it("names the known payment methods in English and keeps an unknown one", async () => {
  serve([
    row("a", "Markt", { _payMethod: "Lastschrift" }),
    row("b", "Kiosk", { _payMethod: "Gutschein" }),
  ]);
  renderView(<Haushaltsbuch />, "en");

  expect(await screen.findByText("Direct debit")).toBeInTheDocument();
  expect(screen.getByText("Gutschein")).toBeInTheDocument();
  expect(screen.getByText("1 duplicate hidden (recurring booking)")).toBeInTheDocument();
});
