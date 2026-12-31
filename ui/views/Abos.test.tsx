// id: ADR-0008
// id: ADR-0014
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import type { RecurringItem, RecurringRule, RecurringStats } from "../../shared/kernel/types.ts";
import { openPage } from "../lib/links.ts";
import { fakeServer, renderView, stored, type FakeRoute } from "../testing/renderView.tsx";
import { Abos } from "./Abos.tsx";

vi.mock("../lib/links.ts", async (original) => ({
  ...(await original<typeof import("../lib/links.ts")>()),
  openPage: vi.fn(),
}));

const HOME = {
  id: "wohnen",
  label: "Wohnen",
  icon: "Home",
  color: "#60a5fa",
  budgetCents: 0,
  keywords: [],
};
const MEDIA = { ...HOME, id: "medien", label: "Medien" };

const STREAM: RecurringItem = {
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

const STATS: RecurringStats = {
  items: [STREAM],
  unconfirmed: [{ ...STREAM, key: "zeitung", desc: "Zeitung", overdue: false, transactions: [] }],
  income: [],
  totalYearlyCents: -11_988,
  totalMonthlyCents: -999,
};

const RULE: RecurringRule = {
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

function serve(routes: Record<string, FakeRoute> = {}) {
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

const button = (name: string | RegExp) => screen.findByRole("button", { name });
const writes = (sent: ReturnType<typeof serve>) => sent.filter(({ method }) => method !== "GET");

beforeEach(() => vi.mocked(openPage).mockClear());

it("shows the totals, the facts of a series, and its bookings", async () => {
  serve();
  renderView(<Abos />);

  expect(await screen.findByText("Erkannte Abos")).toBeInTheDocument();
  expect(screen.getByText("überfällig")).toBeInTheDocument();
  expect(screen.getByRole("heading", { name: /Unbestätigt, zu wenig Daten \(1\)/ })).toBeVisible();
  expect(screen.getByText(/Deine 1 erkannten Abos kosten 119,88/)).toBeInTheDocument();

  fireEvent.click(await button(/^Details zu Stream Dienst.*einblenden/));
  const table = screen.getByRole("table", { name: "Buchungen von Stream Dienst" });
  expect(within(table).getByText("05.03.2026")).toBeInTheDocument();
  expect(within(table).getByText("Medien")).toBeInTheDocument();
});

it("sends the search text to the server", async () => {
  const sent = serve();
  renderView(<Abos />);
  await button(/^Details zu Stream/);

  fireEvent.change(screen.getByRole("searchbox", { name: "Abos durchsuchen" }), {
    target: { value: "stream" },
  });

  await waitFor(() =>
    expect(sent.map(({ url }) => url)).toContain("/api/stats/recurring?q=stream"),
  );
});

it("ignores a series and categorises all its bookings", async () => {
  const sent = serve();
  renderView(<Abos />);

  fireEvent.click(await button("Stream Dienst: Ignorieren (aus Liste entfernen)"));
  const opener = await button("Stream Dienst: Alle Buchungen kategorisieren");
  opener.focus();
  fireEvent.click(opener);
  const dialog = screen.getByRole("dialog", { name: "Alle Buchungen kategorisieren" });
  expect(within(dialog).getByRole("button", { name: "Medien" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  expect(within(dialog).getByText(/aller 3 gefundenen Buchungen/)).toBeInTheDocument();
  fireEvent.click(within(dialog).getByRole("button", { name: "Wohnen" }));
  fireEvent.click(within(dialog).getByRole("button", { name: "Alle kategorisieren" }));

  await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  expect(opener).toHaveFocus();
  expect(writes(sent).map(({ url, body }) => [url, body])).toEqual([
    ["/api/recurring/ignore", { key: "stream dienst" }],
    ["/api/recurring/recategorize", { key: "stream dienst", catId: "wohnen" }],
  ]);
});

it("sets a reminder and deletes it", async () => {
  const sent = serve({
    "GET /api/stats/recurring": () => ({
      ...STATS,
      unconfirmed: [{ ...STATS.unconfirmed[0], reminder: "2026-05-01" }],
    }),
  });
  renderView(<Abos />);

  fireEvent.click(await button("Stream Dienst: Kündigungs-Erinnerung setzen"));
  fireEvent.change(screen.getByLabelText("Erinnerungs-Datum"), {
    target: { value: "2026-06-30" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Speichern" }));
  await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());

  expect(screen.getByText(/Erinnerung am 01.05.2026/)).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Zeitung: Erinnerung löschen" }));

  await waitFor(() => expect(writes(sent)).toHaveLength(2));
  expect(writes(sent).map(({ body }) => body)).toEqual([
    { key: "stream dienst", date: "2026-06-30" },
    { key: "zeitung", date: null },
  ]);
});

it("saves a changed rule", async () => {
  const sent = serve();
  renderView(<Abos />);

  fireEvent.click(await button("Stream Dienst: Dauerauftrag bearbeiten"));
  fireEvent.change(screen.getByLabelText("Erwarteter Betrag (€)"), {
    target: { value: "-12,50" },
  });
  fireEvent.change(screen.getByLabelText("Erwarteter Tag im Monat"), { target: { value: "40" } });
  fireEvent.change(screen.getByLabelText("Toleranz Tage (±)"), { target: { value: "7" } });
  fireEvent.change(screen.getByLabelText("Monatszuordnung"), { target: { value: "calendar" } });
  fireEvent.click(screen.getByLabelText("Betrag in Teilzahlungen"));
  fireEvent.click(screen.getByRole("button", { name: "Speichern" }));

  await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  expect(writes(sent)[0].body).toEqual({
    ...RULE,
    match: {
      ...RULE.match,
      expectedAmountCents: -1_250,
      dateTolerance: 7,
      amountIsPeriodSum: true,
    },
    schedule: { kind: "monthly", dayOfMonth: 31 },
    logicalMonthPolicy: "calendar",
  });
});

it("deletes a rule only after a second click", async () => {
  const sent = serve();
  renderView(<Abos />);

  fireEvent.click(await button("Stream Dienst: Dauerauftrag bearbeiten"));
  fireEvent.click(screen.getByRole("button", { name: "Dauerauftrag Stream Dienst löschen" }));
  expect(writes(sent)).toHaveLength(0);
  fireEvent.click(screen.getByRole("button", { name: "Löschen von Stream Dienst bestätigen" }));

  await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  expect(writes(sent)[0]).toMatchObject({
    method: "DELETE",
    url: "/api/recurring/rules/rule_stream",
  });
});

it("shows the month of the last booking in the household book", async () => {
  serve();
  renderView(<Abos />);

  fireEvent.click(await button("Stream Dienst: Im Haushaltsbuch zeigen"));

  expect(sessionStorage.getItem("finance.month")).toBe("2026-03");
  expect(openPage).toHaveBeenCalledWith("buch");
});

it("keeps the dialog open and says why a write failed", async () => {
  serve({
    "POST /api/recurring/reminder": () => Response.json({ error: "Platte voll" }, { status: 500 }),
  });
  renderView(<Abos />, "en");

  fireEvent.click(await button("Stream Dienst: Set a cancellation reminder"));
  fireEvent.click(screen.getByRole("button", { name: "Save" }));

  const dialog = screen.getByRole("dialog", { name: "Cancellation reminder" });
  expect(await within(dialog).findByRole("alert")).toHaveTextContent(
    "Saving the reminder failed: Platte voll",
  );
});

it("leads to the import when there is no series", async () => {
  serve({
    "GET /api/stats/recurring": () => ({ ...STATS, items: [], unconfirmed: [] }),
  });
  renderView(<Abos />, "en");

  expect(await screen.findByText(/No recurring transactions found/)).toBeInTheDocument();
  expect(screen.getByRole("link", { name: "Go to Import" })).toHaveAttribute("href", "import");
});

it("shows why the page did not load, and loads again", async () => {
  let broken = true;
  serve({
    "GET /api/stats/recurring": () =>
      broken ? Response.json({ error: "Datei unlesbar" }, { status: 500 }) : STATS,
  });
  renderView(<Abos />);

  expect(await screen.findByRole("alert")).toHaveTextContent("Nicht geladen: Datei unlesbar");
  broken = false;
  fireEvent.click(screen.getByRole("button", { name: "Erneut laden" }));
  expect(await button(/^Details zu Stream/)).toBeInTheDocument();
});
