// id: ADR-0023
// id: ADR-0001
// The form sends what was typed and shows the server's answer only: the answer
// below does not follow from the inputs.
import { fireEvent, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import type { DepotStats, DepotWhatIf } from "../../shared/ledger/depot.ts";
import { fakeServer, renderView, type FakeRoute } from "../testing/renderView.tsx";
import { fact, holding, MUSTER, openAddress } from "./Depot.test.fixtures.ts";
import { DepotDetail } from "./DepotDetail.tsx";

const STATS: DepotStats = {
  ...holding({
    ...MUSTER,
    reconciliation: "matches",
    orderedQtyMicro: 10_000_000,
    cashPaidCents: 25_000,
    costDiffCents: 0,
    gainWithDividendsCents: 2_500,
  }),
  bookedOnly: [
    {
      isin: "IE00TEST0B22",
      name: "MUSTER WELT ETF",
      reconciliation: "bookedOnly",
      orderedQtyMicro: 1_000_000,
      cashPaidCents: 100,
      dividendsCents: 0,
      bookings: [],
    },
  ],
};

const ANSWER: DepotWhatIf = {
  isin: "DE000TEST0A1",
  side: "sell",
  qtyMicro: 4_000_000,
  priceE4: 300_000,
  feeCents: 100,
  tradeValueCents: 11_111,
  cashCents: 22_222,
  soldCostCents: 33_333,
  resultCents: -44_444,
  qtyAfterMicro: 5_500_000,
  costAfterCents: 66_666,
  avgPriceAfterE4: 777_777,
};

const EUR = "\u00a0€";

function show(whatIf?: FakeRoute, isin = "DE000TEST0A1", language: "de" | "en" = "de") {
  const sent = fakeServer({
    "GET /api/stats/depot": () => STATS,
    ...(whatIf && { "GET /api/stats/depot/what-if": whatIf }),
  });
  openAddress(`/wertpapier?isin=${isin}`);
  renderView(<DepotDetail />, language);
  return sent;
}

const findForm = () => screen.findByRole("form", { name: "Was-wäre-wenn für MUSTER AG" });

const type = (form: HTMLElement, label: string, value: string) =>
  fireEvent.change(within(form).getByLabelText(label), { target: { value } });

const compute = (form: HTMLElement) =>
  fireEvent.click(within(form).getByRole("button", { name: "Rechnen" }));

function askedParameters(sent: { url: string }[]) {
  const asked = sent.find(({ url }) => url.startsWith("/api/stats/depot/what-if"))!;
  return Object.fromEntries(new URL(asked.url, "http://x").searchParams);
}

describe("Depot page: what if", () => {
  it("sends the typed values and shows the server's figures", async () => {
    const sent = show(() => ANSWER);
    const form = await findForm();
    // The price starts at the effective price of the position.
    expect(within(form).getByLabelText("Kurs in €")).toHaveValue("27,50");
    type(form, "Stück", "4");
    type(form, "Kurs in €", "30");
    type(form, "Gebühr in € (optional)", "1");
    compute(form);

    const card = form.parentElement!;
    expect(await within(card).findByText("Erlös")).toBeInTheDocument();
    expect(fact("Erlös", card)).toBe(`222,22${EUR}`);
    expect(fact("Anteiliger Kaufwert", card)).toBe(`333,33${EUR}`);
    expect(fact("Ergebnis vor Steuern", card)).toBe(`−444,44${EUR}`);
    expect(fact("Verbleibend", card)).toBe("5,5 Stück");
    expect(fact("Ø Kaufkurs danach", card)).toBe(`77,7777${EUR}`);
    expect(askedParameters(sent)).toEqual({
      isin: "DE000TEST0A1",
      side: "sell",
      qty: "4",
      price: "30",
      fee: "1",
    });
  });

  it("labels a purchase with Zahlung, the new Bestand and the break-even price", async () => {
    const sent = show(() => ({
      ...ANSWER,
      side: "buy",
      soldCostCents: null,
      resultCents: null,
    }));
    const form = await findForm();
    fireEvent.click(within(form).getByLabelText("Kaufen", { exact: true }));
    type(form, "Stück", "2");
    compute(form);

    const card = form.parentElement!;
    expect(await within(card).findByText("Zahlung")).toBeInTheDocument();
    expect(fact("Zahlung", card)).toBe(`222,22${EUR}`);
    expect(fact("Neuer Bestand", card)).toBe("5,5 Stück");
    expect(fact("Neuer Kaufwert", card)).toBe(`666,66${EUR}`);
    expect(fact("Neuer Ø Kaufkurs (Gewinnschwelle)", card)).toBe(`77,7777${EUR}`);
    expect(within(card).queryByText("Ergebnis vor Steuern")).toBeNull();
    expect(askedParameters(sent).side).toBe("buy");
  });

  it("shows the server's refusal in an alert", async () => {
    const error = "Du kannst nicht mehr Stück verkaufen, als im Bestand sind";
    show(() => Response.json({ error }, { status: 400 }));
    const form = await findForm();
    type(form, "Stück", "11");
    compute(form);

    expect(await screen.findByRole("alert")).toHaveTextContent("nicht mehr Stück verkaufen");
  });

  it("offers no what-if for a security without a position", async () => {
    show(undefined, "IE00TEST0B22");

    await screen.findByRole("heading", { name: "MUSTER WELT ETF" });
    expect(screen.queryByRole("form", { name: /Was-wäre-wenn/ })).toBeNull();
  });

  it("speaks English in the form and keeps the typed German price", async () => {
    show(undefined, "DE000TEST0A1", "en");

    const form = await screen.findByRole("form", { name: "What if for MUSTER AG" });
    expect(within(form).getByLabelText("Price in €")).toHaveValue("27,50");
    expect(within(form).getByRole("radiogroup", { name: "Buy or sell" })).toBeInTheDocument();
  });
});
