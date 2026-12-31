// id: ADR-0019
import { screen } from "@testing-library/react";
import { expect, it } from "vitest";
import type { Category, TransactionsStats } from "../../shared/kernel/types.ts";
import { fakeServer, renderView, stored } from "../testing/renderView.tsx";
import { Haushaltsbuch } from "./Haushaltsbuch.tsx";

// Every figure comes from the server (ADR-0001).

const category = (id: string, label: string, neutral?: boolean): Category => ({
  id,
  label,
  icon: "Package",
  budgetCents: 0,
  color: "#22c55e",
  neutral,
});

const TRANSACTIONS: TransactionsStats = {
  months: ["2026-07"],
  month: "2026-07",
  totalCount: 2,
  totalSumCents: -2_000,
  neutralInCents: 500_000,
  neutralOutCents: 0,
  groups: [
    {
      date: "2026-07-05",
      dayLabel: "So., 5. Juli",
      daySumCents: -2_000,
      transactions: [
        {
          txId: "own_in",
          date: "2026-07-05",
          desc: "Max Mustermann",
          amountCents: 500_000,
          cat: "transfer",
          neutral: true,
        },
        { txId: "gym", date: "2026-07-05", desc: "Fitness", amountCents: -2_000, cat: "food" },
      ],
    },
  ],
  expected: [],
  deduplicatedCount: 0,
};

it("prints the server's neutral sum and marks the neutral row", async () => {
  fakeServer({
    "GET /api/stats/transactions": () => TRANSACTIONS,
    "GET /api/kv/fdv2_cats": () =>
      stored([category("transfer", "Umbuchung", true), category("food", "Lebensmittel")]),
  });
  renderView(<Haushaltsbuch />);

  const line = await screen.findByText(/Umbuchungen, nicht mitgezählt/);
  expect(line).toHaveTextContent("+5.000,00");

  const mark = screen.getByText("zählt nicht");
  expect(mark.closest("li")).toHaveTextContent("Max Mustermann");
  expect(screen.getByText(/5\.000,00/, { selector: ".fin-buch-amount" })).toHaveClass(
    "fin-buch-neutral",
  );
  expect(screen.getByText(/20,00/, { selector: ".fin-buch-amount" })).not.toHaveClass(
    "fin-buch-neutral",
  );
  expect(
    screen.getByRole("button", { name: /Max Mustermann.*zählt nicht mit/ }),
  ).toBeInTheDocument();
});
