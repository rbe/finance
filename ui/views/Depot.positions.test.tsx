// id: ADR-0023
// id: ADR-0001
// The view shows the server's figures and computes none: the payload below
// carries a value and a gain that do not follow from quantity and price.
import { fireEvent, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { DepotStats } from "../../shared/ledger/depot.ts";
import { fakeServer, renderView } from "../testing/renderView.tsx";
import { cellTexts, csvFile, EMPTY_DEPOT, holding, MUSTER } from "./Depot.test.fixtures.ts";
import { Depot } from "./Depot.tsx";

const ONE: DepotStats = {
  ...holding({
    ...MUSTER,
    qtyMicro: 12_345_000,
    // Deliberately not 12,345 × 27,50 €.
    valueCents: 12_345,
    gainCents: -12_655,
    gainPct: -50.62,
    dividendsCents: 777,
  }),
  asOf: "2026-11-21",
};

const NB = "\u00a0";

function serve(stats: () => unknown, upload?: () => unknown) {
  return fakeServer({
    "GET /api/stats/depot": stats,
    ...(upload && { "PUT /api/depot/positions": upload }),
  });
}

const choosePositions = (file: File, label = "Bestand hochladen (CSV)") =>
  fireEvent.change(screen.getByLabelText(label), { target: { files: [file] } });

describe("Depot view: holdings", () => {
  it("shows an empty state, not an error, before the first upload", async () => {
    serve(() => EMPTY_DEPOT);
    renderView(<Depot />);

    expect(await screen.findByText(/Noch kein Depotbestand/)).toBeInTheDocument();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.queryByRole("table")).toBeNull();
  });

  it("renders the server's figures with the quote date in the heading", async () => {
    serve(() => ONE);
    renderView(<Depot />);

    expect(await screen.findByText("Bestand mit Kursen vom 21.11.2026")).toBeInTheDocument();
    expect(cellTexts(/MUSTER AG/)).toEqual([
      "12,345",
      `250,00${NB}€`,
      `25,00${NB}€`,
      `27,50${NB}€aus Bestand, 20.11.2026`,
      `123,45${NB}€`,
      `−126,55${NB}€−50,62${NB}%`,
      `7,77${NB}€`,
    ]);
    expect(screen.getByText("ältester Kurs 20.11.2026")).toBeInTheDocument();
  });

  it("uploads the chosen file as CSV and reports count and dates", async () => {
    let stats = EMPTY_DEPOT;
    const sent = serve(
      () => stats,
      () => {
        stats = ONE;
        return { count: 1, asOf: "2026-11-21", previousAsOf: null, removedPrices: 0 };
      },
    );
    renderView(<Depot />);
    await screen.findByText(/Noch kein Depotbestand/);

    choosePositions(csvFile("Name;ISIN\n"));

    expect(
      await screen.findByText("1 Position gespeichert, Kurse vom 21.11.2026."),
    ).toBeInTheDocument();
    const put = sent.find(({ url }) => url === "/api/depot/positions");
    expect(put?.method).toBe("PUT");
    expect(new TextDecoder().decode(put?.body as ArrayBuffer)).toBe("Name;ISIN\n");
    const [, init] = vi.mocked(fetch).mock.calls.find(([url]) => url === "/api/depot/positions")!;
    expect(init?.headers).toEqual({ "Content-Type": "text/csv" });
    expect(await screen.findByRole("table")).toBeInTheDocument();
  });

  it("shows the server's refusal of an upload in an alert", async () => {
    const error =
      "Zeile 2 des Depotbestands: Kurs nicht lesbar — bitte den Bestand erneut exportieren";
    serve(
      () => EMPTY_DEPOT,
      () => Response.json({ error }, { status: 422 }),
    );
    renderView(<Depot />);
    await screen.findByText(/Noch kein Depotbestand/);

    choosePositions(csvFile("x"));

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Hochladen fehlgeschlagen: Zeile 2 des Depotbestands: Kurs nicht lesbar",
    );
  });

  it("speaks English and keeps the German form of amounts and dates", async () => {
    serve(() => ONE);
    renderView(<Depot />, "en");

    expect(await screen.findByText("Holdings with prices of 21.11.2026")).toBeInTheDocument();
    expect(screen.getByLabelText("Upload holdings (CSV)")).toBeInTheDocument();
    expect(screen.getByText("oldest price 20.11.2026")).toBeInTheDocument();
    expect(cellTexts(/MUSTER AG/)).toContain(`27,50${NB}€from holdings, 20.11.2026`);
  });

  it("shows why the page did not load, and loads again", async () => {
    let broken = true;
    serve(() =>
      broken ? Response.json({ error: "Datei unlesbar" }, { status: 500 }) : EMPTY_DEPOT,
    );
    renderView(<Depot />);

    expect(await screen.findByRole("alert")).toHaveTextContent("Nicht geladen: Datei unlesbar");
    broken = false;
    fireEvent.click(screen.getByRole("button", { name: "Erneut laden" }));
    expect(await screen.findByText(/Noch kein Depotbestand/)).toBeInTheDocument();
  });
});
