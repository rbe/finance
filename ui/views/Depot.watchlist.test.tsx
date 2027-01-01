// id: ADR-0023 ADR-2027-01-01-n4s
// The view uploads the watchlist export of the bank as its bytes, shows the
// server's figures per watched security, sends an entered price for a watched
// security that is not held, and offers that security the purchase only.
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { DepotWatchedStats } from "../../shared/ledger/depot.ts";
import { fakeServer, renderView } from "../testing/renderView.tsx";
import { cellTexts, csvFile, openAddress, WATCHED, watching } from "./Depot.test.fixtures.ts";
import { Depot } from "./Depot.tsx";
import { DepotDetail } from "./DepotDetail.tsx";

const NB = "\u00a0";

const HELD: DepotWatchedStats = {
  isin: "DE000TEST0A1",
  name: "MUSTER AG",
  kind: "AKTIE",
  held: true,
  refPriceE4: 250_000,
  priceE4: 275_000,
  priceDate: "2026-11-20",
  priceSource: "snapshot",
  listPriceE4: 276_000,
  listPriceDate: "2026-11-21",
  changePct: 10,
};

const table = () => screen.findByRole("table", { name: "Wertpapiere der Beobachtungsliste" });

describe("Depot view: watchlist", () => {
  it("uploads the watchlist as bytes and names the skipped rows", async () => {
    let current = watching();
    const sent = fakeServer({
      "GET /api/stats/depot": () => current,
      "PUT /api/depot/watchlist": () => {
        current = watching(WATCHED);
        return {
          count: 3,
          skipped: 1,
          asOf: "2026-11-21",
          previousAsOf: null,
          removedPrices: 0,
        };
      },
    });
    renderView(<Depot />);
    await screen.findByText(/Noch kein Depotbestand/);

    fireEvent.change(screen.getByLabelText("Beobachtungsliste hochladen (CSV)"), {
      target: { files: [csvFile("Name;ISIN\n")] },
    });

    expect(
      await screen.findByText(
        "3 Wertpapiere der Beobachtungsliste gespeichert, Kurse vom 21.11.2026. " +
          "1 Zeile ohne ISIN ist übersprungen.",
      ),
    ).toHaveAttribute("role", "status");
    const put = sent.find(({ url }) => url === "/api/depot/watchlist");
    expect(put?.method).toBe("PUT");
    expect(new TextDecoder().decode(put?.body as ArrayBuffer)).toBe("Name;ISIN\n");
    const [, init] = vi.mocked(fetch).mock.calls.find(([url]) => url === "/api/depot/watchlist")!;
    expect(init?.headers).toEqual({ "Content-Type": "text/csv" });
    expect(await table()).toBeInTheDocument();
  });

  it("shows each watched security with source and change, a pencil only when not held", async () => {
    fakeServer({ "GET /api/stats/depot": () => watching(WATCHED, HELD) });
    renderView(<Depot />);

    const watched = await table();
    expect(
      screen.getByRole("heading", { name: "Beobachtet, Kurse vom 21.11.2026" }),
    ).toBeInTheDocument();
    expect(cellTexts(/BEOBACHTET AG/, watched)).toEqual([
      `40,00${NB}€`,
      `42,50${NB}€aus Beobachtungsliste, 21.11.2026`,
      `+6,25${NB}%`,
    ]);
    expect(cellTexts(/MUSTER AG/, watched)).toEqual([
      `25,00${NB}€`,
      `27,50${NB}€aus Bestand, 20.11.2026`,
      `+10,00${NB}%`,
    ]);
    expect(within(watched).getByRole("row", { name: /MUSTER AG/ })).toHaveTextContent("im Bestand");
    expect(
      screen.getByRole("button", { name: "Kurs für BEOBACHTET AG eingeben" }),
    ).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Kurs für MUSTER AG eingeben" })).toBeNull();
  });

  it("sends an entered price for a watched security and names the list's price", async () => {
    const sent = fakeServer({
      "GET /api/stats/depot": () => watching(WATCHED),
      "PUT /api/depot/prices/DE000TEST0E3": () => ({
        isin: WATCHED.isin,
        priceE4: 440_000,
        date: "2026-11-24",
      }),
    });
    renderView(<Depot />);

    fireEvent.click(await screen.findByRole("button", { name: "Kurs für BEOBACHTET AG eingeben" }));
    const form = screen.getByRole("form", { name: "Kurs für BEOBACHTET AG eingeben" });
    expect(within(form).getByText(/^Kurs aus Beobachtungsliste:/)).toBeInTheDocument();
    fireEvent.change(within(form).getByLabelText("Kurs in €"), { target: { value: "44" } });
    fireEvent.click(within(form).getByRole("button", { name: "Fertig" }));

    await waitFor(() => expect(sent.some(({ method }) => method === "PUT")).toBe(true));
    const put = sent.find(({ method }) => method === "PUT");
    expect(put?.url).toBe("/api/depot/prices/DE000TEST0E3");
    expect(put?.body).toMatchObject({ price: "44" });
  });

  it("offers a watched security that is not held the purchase only", async () => {
    const sent = fakeServer({
      "GET /api/stats/depot": () => watching(WATCHED),
      "GET /api/stats/depot/what-if": () => ({
        isin: WATCHED.isin,
        side: "buy",
        tradeValueCents: 8_500,
        feeCents: 0,
        cashCents: 8_500,
        soldCostCents: null,
        resultCents: null,
        qtyAfterMicro: 2_000_000,
        costAfterCents: 8_500,
        avgPriceAfterE4: 425_000,
      }),
    });
    openAddress("/wertpapier?isin=DE000TEST0E3");
    renderView(<DepotDetail />);

    await screen.findByRole("heading", { name: "BEOBACHTET AG" });
    expect(screen.getByText("Einstandskurs").nextElementSibling?.textContent).toBe(`40,00${NB}€`);
    const form = screen.getByRole("form", { name: "Was-wäre-wenn für BEOBACHTET AG" });
    expect(within(form).queryByRole("radiogroup")).toBeNull();
    expect(within(form).getByLabelText("Kurs in €")).toHaveValue("42,50");
    fireEvent.change(within(form).getByLabelText("Stück"), { target: { value: "2" } });
    fireEvent.click(within(form).getByRole("button", { name: "Rechnen" }));

    await screen.findByText("Zahlung");
    const asked = sent.find(({ url }) => url.startsWith("/api/stats/depot/what-if"))!;
    expect(new URL(asked.url, "http://x").searchParams.get("side")).toBe("buy");
  });
});
