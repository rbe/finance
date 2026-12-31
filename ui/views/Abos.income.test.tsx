// id: ADR-0008
// id: ADR-0014
import { fireEvent, screen, waitFor } from "@testing-library/react";
import { expect, it } from "vitest";
import type { RecurringItem, RecurringRule, RecurringStats } from "../../shared/kernel/types.ts";
import { fakeServer, renderView, stored } from "../testing/renderView.tsx";
import { Abos } from "./Abos.tsx";

// Recurring income has its own list, outside the costs, and becomes a
// "Regelmäßige Einnahme", not a "Dauerauftrag", which is an outgoing payment.

const SALARY: RecurringItem = {
  key: "arbeitgeber gmbh",
  desc: "Arbeitgeber GmbH",
  count: 3,
  avgCents: 250_000,
  freq: "monthly",
  periodCents: 250_000,
  yearlyCents: 3_000_000,
  next: "2026-04-27",
  overdue: false,
  confidence: "high",
  transactions: [],
};

const STATS: RecurringStats = {
  items: [],
  unconfirmed: [],
  income: [SALARY],
  totalYearlyCents: 0,
  totalMonthlyCents: 0,
};

const INCOME_RULE: RecurringRule = {
  id: "rule_income",
  label: SALARY.desc,
  direction: "income",
  defaultCat: "other",
  match: {
    descKey: SALARY.key,
    expectedAmountCents: 250_000,
    amountTolerancePct: 5,
    dateTolerance: 5,
  },
  schedule: { kind: "monthly", dayOfMonth: 27 },
  active: true,
  startMonth: "2026-01",
  logicalMonthPolicy: "scheduledMonth",
  deduplicateStats: true,
  projectFuture: false,
};

function serve(stats: RecurringStats) {
  return fakeServer({
    "GET /api/stats/recurring": () => stats,
    "GET /api/recurring/rules": () => [],
    "GET /api/kv/fdv2_cats": () => stored([]),
    "POST /api/recurring/rules/from-detection": () => INCOME_RULE,
  });
}

it("lists the salary apart and turns it into an income rule", async () => {
  const sent = serve(STATS);
  renderView(<Abos />);

  await screen.findByRole("heading", { name: "Regelmäßige Einnahmen" });
  expect(screen.getByText("Arbeitgeber GmbH")).toBeInTheDocument();
  // No cancel reminder for a salary.
  expect(
    screen.queryByRole("button", { name: /Kündigungs-Erinnerung setzen/ }),
  ).not.toBeInTheDocument();

  fireEvent.click(
    screen.getByRole("button", {
      name: "Arbeitgeber GmbH: Als regelmäßige Einnahme festlegen",
    }),
  );

  const posts = () => sent.filter(({ method }) => method === "POST");
  await waitFor(() => expect(posts()).toHaveLength(1));
  expect(posts()[0]).toEqual({
    method: "POST",
    url: "/api/recurring/rules/from-detection",
    body: { key: "arbeitgeber gmbh", direction: "income" },
  });
  expect(
    await screen.findByRole("dialog", { name: "Regelmäßige Einnahme bearbeiten" }),
  ).toBeInTheDocument();
  expect(screen.queryByText("Dauerauftrag bearbeiten")).not.toBeInTheDocument();
});

it("shows the rent of both parts per month, not the mean booking", async () => {
  // Invented rent of 1 000 € a month, paid in two parts of 600 € and 400 €.
  const rent: RecurringItem = {
    key: "miete wohnung",
    desc: "Miete Wohnung",
    count: 6,
    avgCents: -50_000,
    freq: "monthly",
    periodCents: -100_000,
    yearlyCents: -1_200_000,
    next: "2026-04-03",
    overdue: false,
    confidence: "high",
    transactions: [],
  };
  serve({
    ...STATS,
    items: [rent],
    income: [],
    totalYearlyCents: -1_200_000,
    totalMonthlyCents: -100_000,
  });
  renderView(<Abos />);

  const row = await screen.findByRole("button", { name: /^Details zu Miete Wohnung/ });
  expect(row.getAttribute("aria-label")).toMatch(/1\.000,00\s*€\/Monat/);
  expect(row.getAttribute("aria-label")).not.toMatch(/500,00/);
});
