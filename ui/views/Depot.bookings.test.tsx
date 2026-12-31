// id: ADR-0023
// id: ADR-0001
// The views show the server's figures and compute none: the balance and the
// sums of the payload deliberately do not follow from its rows.
import { fireEvent, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import type { DepotPositionStats, DepotStats } from "../../shared/ledger/depot.ts";
import { fakeServer, renderView } from "../testing/renderView.tsx";
import { EMPTY_DEPOT, fact, holding, MUSTER, openAddress } from "./Depot.test.fixtures.ts";
import { Depot } from "./Depot.tsx";
import { DepotDetail } from "./DepotDetail.tsx";

const BOOKED: DepotPositionStats = {
  ...MUSTER,
  costCents: 25_100,
  avgPriceE4: 251_000,
  gainCents: 2_400,
  gainPct: 9.56,
  reconciliation: "differs",
  orderedQtyMicro: 5_000_000,
  cashPaidCents: 25_000,
  costDiffCents: 100,
  dividendsCents: 1_250,
  dividendsByYear: [{ year: "2026", cents: 1_250 }],
  gainWithDividendsCents: 3_650,
  bookings: [
    {
      txId: "depot_a",
      date: "2026-10-02",
      kind: "purchase",
      qtyMicro: 10_000_000,
      amountCents: -25_000,
    },
    {
      txId: "depot_b",
      date: "2026-10-15",
      kind: "dividend",
      qtyMicro: 10_000_000,
      amountCents: 1_250,
    },
  ],
};

const STATS: DepotStats = {
  ...holding(BOOKED),
  totals: { ...holding(BOOKED).totals, cashPaidCents: 139_998, dividendsCents: 1_250 },
  bookedOnly: [
    {
      isin: "IE00TEST0B22",
      name: "MUSTER WELT ETF",
      reconciliation: "bookedOnly",
      orderedQtyMicro: 33_048_000,
      cashPaidCents: 114_998,
      dividendsCents: 0,
      bookings: [
        {
          txId: "depot_c",
          date: "2026-11-03",
          kind: "purchase",
          qtyMicro: 30_000_000,
          amountCents: -105_000,
        },
      ],
    },
  ],
  unassigned: [
    {
      txId: "depot_d",
      date: "2026-11-05",
      kind: "purchase",
      qtyMicro: null,
      amountCents: -1_000,
      desc: "Kauf H DAMAGED AG",
    },
  ],
  cashFlows: [
    {
      year: "2026",
      depositsCents: 170_000,
      payoutsCents: -15_000,
      purchasesCents: -139_998,
      salesCents: 13_000,
      settlementsCents: 55,
      dividendsCents: 1_250,
      taxRefundsCents: 422,
      otherCents: -100,
      totalCents: 29_629,
    },
  ],
  // Deliberately not the sum of the year rows.
  cashBalanceCents: 12_345,
  bookingCount: 15,
};

const serve = (stats: DepotStats = STATS) => fakeServer({ "GET /api/stats/depot": () => stats });

function showSecurity(isin: string, language: "de" | "en" = "de") {
  openAddress(`/wertpapier?isin=${isin}`);
  return renderView(<DepotDetail />, language);
}

describe("Depot view: bookings, costs, balance", () => {
  it("shows Saldo laut Buchungen from the server with its note and three causes", async () => {
    serve();
    renderView(<Depot />);

    await screen.findByRole("heading", { name: "Zahlungsflüsse" });
    expect(fact("Saldo laut Buchungen")).toBe("123,45\u00a0€");
    const note = screen.getByText(/nicht der Kontostand der Bank/);
    expect(note).toHaveTextContent("ab der Kontoeröffnung");
    expect(note).toHaveTextContent("später stornierte Buchung");
    expect(note).toHaveTextContent("umformulierte Buchung zählt doppelt");
    const year = screen.getByRole("row", { name: /^2026/ });
    expect(within(year).getAllByRole("cell").at(-1)?.textContent).toBe("+296,29\u00a0€");
  });

  it("links each position and each security without a position to its page", async () => {
    serve();
    renderView(<Depot />);

    expect(await screen.findByRole("link", { name: "MUSTER AG" })).toHaveAttribute(
      "href",
      "wertpapier?isin=DE000TEST0A1",
    );
    expect(screen.getByRole("link", { name: "MUSTER WELT ETF" })).toHaveAttribute(
      "href",
      "wertpapier?isin=IE00TEST0B22",
    );
  });

  it("lists an unassigned row with its text, and the costs with the fee sentence", async () => {
    serve();
    renderView(<Depot />);

    await screen.findByRole("heading", { name: "Nicht zugeordnet" });
    expect(screen.getByText("Kauf H DAMAGED AG")).toBeInTheDocument();
    expect(fact("Gezahlt laut Buchungen")).toBe("1.399,98\u00a0€");
    expect(screen.getAllByText(/Ordergebühren sind im Kaufwert enthalten/)).not.toHaveLength(0);
  });
});

describe("Depot page per security", () => {
  it("shows a held position's figures, costs, note and bookings", async () => {
    serve();
    showSecurity("DE000TEST0A1");

    expect(await screen.findByRole("heading", { name: "MUSTER AG" })).toBeInTheDocument();
    expect(fact("Erfolg mit Dividenden")).toBe("+36,50\u00a0€");
    expect(fact("Differenz")).toBe("+1,00\u00a0€");
    expect(screen.getByRole("note")).toHaveTextContent(
      "Laut Käufen und Verkäufen 5 Stück, im Bestand 10 Stück.",
    );
    const table = screen.getByRole("table", { name: "Buchungen zu MUSTER AG" });
    const rows = within(table).getAllByRole("row").slice(1);
    expect(rows.map((r) => r.textContent)).toEqual([
      "02.10.2026Kauf10−250,00\u00a0€",
      "15.10.2026Dividende10+12,50\u00a0€",
    ]);
  });

  it("shows a security without a position with its bookings and a note", async () => {
    serve();
    showSecurity("IE00TEST0B22");

    expect(await screen.findByRole("heading", { name: "MUSTER WELT ETF" })).toBeInTheDocument();
    expect(fact("Stück laut Buchungen")).toBe("33,048");
    expect(screen.getByRole("note")).toHaveTextContent("nicht im Bestand, aber in den Buchungen");
  });

  it("says so for an ISIN that is neither held nor booked", async () => {
    serve();
    showSecurity("DE000TEST0Z9");

    expect(
      await screen.findByText(
        "Dieses Wertpapier ist weder im Bestand noch in den Buchungen noch auf der " +
          "Beobachtungsliste.",
      ),
    ).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Depot" })).toHaveAttribute("href", "depot");
  });

  it("says the same without an ISIN, on an empty depot, with the way back", async () => {
    serve(EMPTY_DEPOT);
    openAddress("/wertpapier");
    renderView(<DepotDetail />, "en");

    expect(await screen.findByText(/This security is not in the holdings/)).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Security" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Securities" })).toHaveAttribute("href", "depot");
  });

  it("shows why the page did not load, and loads again", async () => {
    let broken = true;
    fakeServer({
      "GET /api/stats/depot": () =>
        broken ? Response.json({ error: "Datei unlesbar" }, { status: 500 }) : STATS,
    });
    showSecurity("DE000TEST0A1");

    expect(await screen.findByRole("alert")).toHaveTextContent("Nicht geladen: Datei unlesbar");
    broken = false;
    fireEvent.click(screen.getByRole("button", { name: "Erneut laden" }));
    expect(await screen.findByRole("heading", { name: "MUSTER AG" })).toBeInTheDocument();
  });
});
