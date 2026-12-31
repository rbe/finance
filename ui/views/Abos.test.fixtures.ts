import { screen } from "@testing-library/react";
import type { RecurringItem, RecurringRule, RecurringStats } from "../../shared/kernel/types.ts";
import { fakeServer, stored, type FakeRoute } from "../testing/renderView.tsx";

const HOME = {
  id: "wohnen",
  label: "Wohnen",
  icon: "Home",
  color: "#60a5fa",
  budgetCents: 0,
  keywords: [],
};
export const MEDIA = { ...HOME, id: "medien", label: "Medien" };

export const STREAM: RecurringItem = {
  key: "stream dienst",
  desc: "Stream Dienst",
  count: 3,
  avgCents: -999,
  freq: "monthly",
  periodCents: -999,
  yearlyCents: -11_988,
  next: "2026-04-05",
  overdue: true,
  confidence: "high",
  transactions: [
    { txId: "t1", date: "2026-03-05", desc: "Stream März", amountCents: -999, cat: "medien" },
  ],
};

export const STATS: RecurringStats = {
  items: [STREAM],
  unconfirmed: [{ ...STREAM, key: "zeitung", desc: "Zeitung", overdue: false, transactions: [] }],
  income: [],
  totalYearlyCents: -11_988,
  totalMonthlyCents: -999,
};

export const RULE: RecurringRule = {
  id: "rule_stream",
  label: "Stream Dienst",
  direction: "expense",
  defaultCat: "medien",
  match: {
    descKey: STREAM.key,
    expectedAmountCents: -999,
    amountTolerancePct: 5,
    dateTolerance: 5,
  },
  schedule: { kind: "monthly", dayOfMonth: 5 },
  active: true,
  startMonth: "2026-01",
  logicalMonthPolicy: "scheduledMonth",
  deduplicateStats: true,
  projectFuture: false,
};

export function serve(routes: Record<string, FakeRoute> = {}) {
  return fakeServer({
    "GET /api/stats/recurring": () => STATS,
    "GET /api/recurring/rules": () => [RULE],
    "GET /api/kv/fdv2_cats": () => stored([HOME, MEDIA]),
    "POST /api/recurring/ignore": () => ({ ignored: true }),
    "POST /api/recurring/recategorize": () => ({ updated: 3 }),
    "POST /api/recurring/reminder": () => ({}),
    "PATCH /api/recurring/rules/rule_stream": () => RULE,
    "DELETE /api/recurring/rules/rule_stream": () => new Response(null, { status: 204 }),
    ...routes,
  });
}

export const button = (name: string | RegExp) => screen.findByRole("button", { name });
export const writes = (sent: ReturnType<typeof serve>) =>
  sent.filter(({ method }) => method !== "GET");
