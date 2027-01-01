// id: ADR-0023 ADR-2027-01-01-n4s
// The view sends the price as typed and shows the server's figures, source and
// date; it decides nothing about which price counts.
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { localDateKey } from "../../shared/kernel/dateKey.ts";
import { fakeServer, renderView, type FakeRoute } from "../testing/renderView.tsx";
import { cellTexts, csvFile, holding, MUSTER } from "./Depot.test.fixtures.ts";
import { Depot } from "./Depot.tsx";

const PRICE_URL = "/api/depot/prices/DE000TEST0A1";
const SNAPSHOT = holding(MUSTER);
const MANUAL = holding({
  ...MUSTER,
  priceE4: 300_000,
  priceDate: "2026-11-24",
  priceSource: "manual",
  valueCents: 30_000,
  gainCents: 5_000,
  gainPct: 20,
});

const SHOWN_SNAPSHOT = "27,50\u00a0€aus Bestand, 20.11.2026";
const SHOWN_MANUAL = "30,00\u00a0€manuell, 24.11.2026";

const priceCell = () => cellTexts(/MUSTER AG/)[3];

function serve(stats: () => unknown, routes: Record<string, FakeRoute> = {}) {
  return fakeServer({ "GET /api/stats/depot": stats, ...routes });
}

async function openPriceForm() {
  const pencil = await screen.findByRole("button", { name: "Kurs für MUSTER AG eingeben" });
  fireEvent.click(pencil);
  return screen.getByRole("form", { name: "Kurs für MUSTER AG eingeben" });
}

const typePrice = (form: HTMLElement, value: string) =>
  fireEvent.change(within(form).getByLabelText("Kurs in €"), { target: { value } });

const done = (form: HTMLElement) =>
  fireEvent.click(within(form).getByRole("button", { name: "Fertig" }));

describe("Depot view: entering prices", () => {
  it("shows an entered price with „manuell“ and its date", async () => {
    serve(() => MANUAL);
    renderView(<Depot />);

    await screen.findByRole("table");
    expect(priceCell()).toBe(SHOWN_MANUAL);
  });

  it("sends the price as typed with today's date and shows the server's answer", async () => {
    let current = SNAPSHOT;
    const sent = serve(() => current, {
      [`PUT ${PRICE_URL}`]: () => {
        current = MANUAL;
        return { isin: "DE000TEST0A1", priceE4: 300_000, date: "2026-11-24" };
      },
    });
    renderView(<Depot />);
    await screen.findByRole("table");
    expect(priceCell()).toBe(SHOWN_SNAPSHOT);

    const form = await openPriceForm();
    expect(within(form).getByLabelText("Datum")).toHaveValue(localDateKey());
    // Only an entered price can be removed.
    expect(within(form).queryByRole("button", { name: /Kurs aus Bestand verwenden/ })).toBeNull();
    typePrice(form, "30");
    done(form);

    await waitFor(() => expect(priceCell()).toBe(SHOWN_MANUAL));
    const put = sent.find(({ method }) => method === "PUT");
    expect(put?.url).toBe(PRICE_URL);
    expect(put?.body).toEqual({ price: "30", date: localDateKey() });
    await waitFor(() => expect(screen.queryByRole("form")).toBeNull());
    expect(screen.getByRole("button", { name: "Kurs für MUSTER AG eingeben" })).toHaveFocus();
  });

  it("shows the server's refusal in the form and keeps it open", async () => {
    const error =
      "Kurs nicht lesbar — bitte als Zahl mit höchstens 4 Nachkommastellen eingeben, z. B. 12,3456";
    serve(() => SNAPSHOT, {
      [`PUT ${PRICE_URL}`]: () => Response.json({ error }, { status: 400 }),
    });
    renderView(<Depot />);

    const form = await openPriceForm();
    typePrice(form, "12,3456");
    done(form);

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Kurs nicht gespeichert: Kurs nicht lesbar",
    );
    expect(screen.getAllByRole("alert")).toHaveLength(1);
    expect(within(form).getByLabelText("Kurs in €")).toHaveValue("12,3456");
    fireEvent.click(within(form).getByRole("button", { name: "Ohne Speichern schließen" }));
    expect(screen.queryByRole("form")).toBeNull();
  });

  it("removes an entered price with DELETE and shows the snapshot's price again", async () => {
    let current = MANUAL;
    const sent = serve(() => current, {
      [`DELETE ${PRICE_URL}`]: () => {
        current = SNAPSHOT;
        return new Response(null, { status: 204 });
      },
    });
    renderView(<Depot />);

    await openPriceForm();
    // The default text matcher folds the NBSP before € into a space.
    expect(screen.getByText("Kurs aus Bestand: 27,50 € vom 20.11.2026")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Kurs aus Bestand verwenden: MUSTER AG" }));

    await waitFor(() => expect(priceCell()).toBe(SHOWN_SNAPSHOT));
    expect(sent.map(({ method, url }) => `${method} ${url}`)).toContain(`DELETE ${PRICE_URL}`);
  });

  it("stores a price without a button and keeps the form open", async () => {
    let current = SNAPSHOT;
    const sent = serve(() => current, {
      [`PUT ${PRICE_URL}`]: () => {
        current = MANUAL;
        return { isin: "DE000TEST0A1", priceE4: 300_000, date: "2026-11-24" };
      },
    });
    renderView(<Depot />);

    const form = await openPriceForm();
    typePrice(form, "30");
    fireEvent.blur(within(form).getByLabelText("Kurs in €"));

    expect(await within(form).findByText("Gespeichert.")).toBeInTheDocument();
    expect(within(form).getByLabelText("Kurs in €")).toHaveValue("30");
    expect(screen.getByText("30,00 €")).toBeInTheDocument();
    expect(sent.filter(({ method }) => method === "PUT")).toHaveLength(1);
  });

  it("names a price that is none, and stays open until it is given up", async () => {
    const sent = serve(() => SNAPSHOT);
    renderView(<Depot />);

    const form = await openPriceForm();
    typePrice(form, "abc");
    done(form);
    fireEvent.click(screen.getByRole("button", { name: "Kurs für MUSTER AG eingeben" }));

    expect(
      await within(form).findByText(/Noch nicht gespeichert\. Kurs in €: Gib einen Kurs über 0/),
    ).toBeInTheDocument();
    expect(screen.getByRole("form")).toBeInTheDocument();
    expect(sent.every(({ method }) => method === "GET")).toBe(true);
    fireEvent.click(within(form).getByRole("button", { name: "Ohne Speichern schließen" }));
    expect(screen.queryByRole("form")).toBeNull();
  });

  it("closes an untouched form with Fertig and returns the focus", async () => {
    const sent = serve(() => SNAPSHOT);
    renderView(<Depot />);

    const form = await openPriceForm();
    done(form);

    await waitFor(() => expect(screen.queryByRole("form")).toBeNull());
    expect(screen.getByRole("button", { name: "Kurs für MUSTER AG eingeben" })).toHaveFocus();
    expect(sent.every(({ method }) => method === "GET")).toBe(true);
  });

  it("names the entered prices an upload replaced", async () => {
    serve(() => SNAPSHOT, {
      "PUT /api/depot/positions": () => ({
        count: 1,
        asOf: "2026-11-25",
        previousAsOf: "2026-11-20",
        removedPrices: 1,
      }),
    });
    renderView(<Depot />);
    await screen.findByRole("table");

    fireEvent.change(screen.getByLabelText("Bestand hochladen (CSV)"), {
      target: { files: [csvFile("x")] },
    });

    expect(
      await screen.findByText(
        "1 Position gespeichert, Kurse vom 25.11.2026. Der ersetzte Bestand hatte Kurse vom " +
          "20.11.2026. 1 eingegebener Kurs ist durch den Bestand ersetzt.",
      ),
    ).toBeInTheDocument();
  });
});
