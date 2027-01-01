// id: ADR-0008 ADR-0014 ADR-2027-01-01-n4s
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import { openPage } from "../lib/links.ts";
import { renderView, stored } from "../testing/renderView.tsx";
import { button, MEDIA, RULE, serve, STATS, STREAM, writes } from "./Abos.test.fixtures.ts";
import { Abos } from "./Abos.tsx";

vi.mock("../lib/links.ts", async (original) => ({
  ...(await original<typeof import("../lib/links.ts")>()),
  openPage: vi.fn(),
}));

beforeEach(() => vi.mocked(openPage).mockClear());

it("shows the totals, the facts of a series, and its bookings", async () => {
  serve();
  renderView(<Abos />);

  expect(await screen.findByText("Erkannte Abos")).toBeInTheDocument();
  expect(screen.getByText("überfällig")).toBeInTheDocument();
  expect(screen.getByRole("heading", { name: /Unbestätigt, zu wenig Daten \(1\)/ })).toBeVisible();
  expect(screen.getByText(/Dein erkanntes Abo kostet 119,88/)).toBeInTheDocument();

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
  fireEvent.click(screen.getByRole("button", { name: "Fertig" }));
  await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());

  expect(screen.getByText(/Erinnerung am 01.05.2026/)).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Zeitung: Erinnerung löschen" }));

  await waitFor(() => expect(writes(sent)).toHaveLength(2));
  expect(writes(sent).map(({ body }) => body)).toEqual([
    { key: "stream dienst", date: "2026-06-30" },
    { key: "zeitung", date: null },
  ]);
});

it("stores a changed rule", async () => {
  const sent = serve();
  renderView(<Abos />);

  fireEvent.click(await button("Stream Dienst: Dauerauftrag bearbeiten (Regel vorhanden)"));
  fireEvent.change(screen.getByLabelText("Erwarteter Betrag (€)"), {
    target: { value: "-12,50" },
  });
  fireEvent.change(screen.getByLabelText("Erwarteter Tag im Monat"), { target: { value: "31" } });
  fireEvent.change(screen.getByLabelText("Toleranz Tage (±)"), { target: { value: "7" } });
  fireEvent.change(screen.getByLabelText("Monatszuordnung"), { target: { value: "calendar" } });
  fireEvent.click(screen.getByLabelText("Betrag in Teilzahlungen"));
  fireEvent.click(screen.getByRole("button", { name: "Fertig" }));

  await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  expect(writes(sent)).toHaveLength(1);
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

  fireEvent.click(await button("Stream Dienst: Dauerauftrag bearbeiten (Regel vorhanden)"));
  fireEvent.click(screen.getByRole("button", { name: "Dauerauftrag Stream Dienst löschen" }));
  expect(writes(sent)).toHaveLength(0);
  fireEvent.click(screen.getByRole("button", { name: "Löschen von Stream Dienst bestätigen" }));

  await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  expect(writes(sent)[0]).toMatchObject({
    method: "DELETE",
    url: "/api/recurring/rules/rule_stream",
  });
});

it("deletes a rule without storing a change that still waits", async () => {
  const sent = serve();
  renderView(<Abos />);

  fireEvent.click(await button("Stream Dienst: Dauerauftrag bearbeiten (Regel vorhanden)"));
  fireEvent.click(screen.getByRole("button", { name: "Dauerauftrag Stream Dienst löschen" }));
  fireEvent.change(screen.getByLabelText("Name"), { target: { value: "" } });
  fireEvent.click(screen.getByRole("button", { name: "Löschen von Stream Dienst bestätigen" }));

  await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  expect(writes(sent).map(({ method }) => method)).toEqual(["DELETE"]);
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
  const date = screen.getByLabelText("Reminder date");
  fireEvent.change(date, { target: { value: "2026-06-30" } });
  fireEvent.blur(date);

  const dialog = screen.getByRole("dialog", { name: "Cancellation reminder" });
  expect(await within(dialog).findByRole("alert")).toHaveTextContent(
    "Saving the reminder failed: Platte voll",
  );
  expect(screen.getAllByRole("alert")).toHaveLength(1);
  expect(date).toHaveValue("2026-06-30");
  fireEvent.click(within(dialog).getByRole("button", { name: "Close without saving" }));
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
});

it("stores a reminder without a button, and does not store a half typed year", async () => {
  const sent = serve();
  renderView(<Abos />);

  fireEvent.click(await button("Stream Dienst: Kündigungs-Erinnerung setzen"));
  const date = screen.getByLabelText("Erinnerungs-Datum");
  fireEvent.change(date, { target: { value: "0002-06-30" } });
  fireEvent.blur(date);
  expect(
    screen.getByText(/Noch nicht gespeichert\. Erinnerungs-Datum: Gib ein ganzes Datum/),
  ).toBeInTheDocument();
  expect(writes(sent)).toEqual([]);

  fireEvent.change(date, { target: { value: "2026-06-30" } });
  fireEvent.blur(date);

  expect(await screen.findByText("Gespeichert.")).toBeInTheDocument();
  expect(writes(sent).map(({ body }) => body)).toEqual([
    { key: "stream dienst", date: "2026-06-30" },
  ]);
  expect(screen.getByRole("dialog")).toBeInTheDocument();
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

/** Serves a list that loses each ignored series, as the server does. */
function serveIgnoring() {
  const ignored: string[] = [];
  const second = { ...STREAM, key: "musik", desc: "Musik" };
  return serve({
    "GET /api/stats/recurring": () => ({
      ...STATS,
      items: [STREAM, second].filter(({ key }) => !ignored.includes(key)),
    }),
    "POST /api/recurring/ignore": (sent) => {
      ignored.push((sent.body as { key: string }).key);
      return { ignored: true };
    },
  });
}

// id: ADR-2026-12-31-z99
it("moves the focus to the next row, then to the heading, after ignoring", async () => {
  serveIgnoring();
  renderView(<Abos />);
  const ignore = async (name: string) => {
    const opener = await button(`${name}: Ignorieren (aus Liste entfernen)`);
    opener.focus();
    fireEvent.click(opener);
  };

  await ignore("Stream Dienst");
  await waitFor(() =>
    expect(screen.getByRole("button", { name: /^Details zu Musik/ })).toHaveFocus(),
  );
  await ignore("Musik");
  await waitFor(() => expect(screen.getByText("Wiederkehrende Zahlungen")).toHaveFocus());
});

// id: ADR-2026-12-31-z99
it("names the states of a series on its row button", async () => {
  serve({
    "GET /api/stats/recurring": () => ({
      ...STATS,
      unconfirmed: [{ ...STATS.unconfirmed[0], reminder: "2026-05-01" }],
    }),
  });
  renderView(<Abos />);

  expect(await button(/^Details zu Stream Dienst.*, überfällig$/)).toBeInTheDocument();
  expect(
    await button(/^Details zu Zeitung.*, nächste: 05\.04\.2026, Erinnerung am 01\.05\.2026$/),
  ).toBeInTheDocument();
});

// id: ADR-2026-12-31-z99
it("marks a series with a rule by a filled pin and in the name", async () => {
  serve();
  renderView(<Abos />);

  const set = await button("Stream Dienst: Dauerauftrag bearbeiten (Regel vorhanden)");
  const unset = await button("Zeitung: Als Dauerauftrag definieren");
  expect(set.querySelector("svg")).toHaveAttribute("fill", "currentColor");
  expect(unset.querySelector("svg")).toHaveAttribute("fill", "none");
});

// id: ADR-2026-12-31-z99
it.each([
  ["de", /Dein erkanntes Abo kostet/, /der einen gefundenen Buchung/, "Alle Buchungen"],
  ["en", /Your 1 detected subscription costs/, /the one booking found/, "Categorise all"],
] as const)("uses the singular for one in %s", async (language, savings, note, action) => {
  serve({ "GET /api/stats/recurring": () => ({ ...STATS, items: [{ ...STREAM, count: 1 }] }) });
  renderView(<Abos />, language);

  expect(await screen.findByText(savings)).toBeInTheDocument();
  fireEvent.click(await button(new RegExp(`^Stream Dienst: ${action}`)));
  expect(screen.getByText(note)).toBeInTheDocument();
});

// id: ADR-2026-12-31-z99
it("says that the categories did not load, and loads them again", async () => {
  let broken = true;
  serve({
    "GET /api/kv/fdv2_cats": () =>
      broken ? Response.json({ error: "Datei unlesbar" }, { status: 500 }) : stored([MEDIA]),
  });
  renderView(<Abos />);

  expect(await screen.findByRole("alert")).toHaveTextContent(
    "Kategorien nicht geladen: Datei unlesbar",
  );
  broken = false;
  fireEvent.click(screen.getByRole("button", { name: "Kategorien erneut laden" }));
  await waitFor(() => expect(screen.queryByRole("alert")).not.toBeInTheDocument());
});

it("removes a reminder that the keyboard emptied without a change event", async () => {
  const sent = serve();
  renderView(<Abos />);
  fireEvent.click(await button("Stream Dienst: Kündigungs-Erinnerung setzen"));
  const date = screen.getByLabelText<HTMLInputElement>("Erinnerungs-Datum");
  fireEvent.change(date, { target: { value: "2026-06-30" } });
  fireEvent.blur(date);
  await screen.findByText("Gespeichert.");

  // Chromium empties the field part by part and sends only key events.
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(date, "");
  fireEvent.keyUp(date, { key: "Backspace" });
  fireEvent.blur(date);

  await waitFor(() => expect(writes(sent)).toHaveLength(2));
  expect(writes(sent)[1].body).toEqual({ key: "stream dienst", date: null });
});
