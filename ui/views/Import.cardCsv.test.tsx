// id: ADR-0020
import { fireEvent, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import type { Category, ParseMeta, Transaction } from "../../shared/kernel/types.ts";
import { fakeServer, renderView, stored } from "../testing/renderView.tsx";
import { Import } from "./Import.tsx";

// The credit-card export (ADR-0020) is Windows-1252, so the page sends its
// bytes as they are and the server decodes them. A card has no IBAN and no
// balances.

const CATS: Category[] = [
  { id: "other", label: "Sonstiges", icon: "Package", budgetCents: 0, color: "#999999" },
];

const META: ParseMeta = {
  iban: "",
  bank: "Kreditkarte •••• 0001",
  openBal: null,
  closeBal: null,
};

const ROWS: Transaction[] = [
  {
    txId: "card_0001_aaaaaaaaaaaaaaaaaaaaaaaa",
    date: "2026-11-19",
    desc: "MUSTER BUCHHANDEL",
    amountCents: -3_000,
    _payMethod: "Kreditkarte",
  },
];

it("sends the bytes of the file as text/csv and previews it without balances", async () => {
  const sent = fakeServer({
    "GET /api/kv/fdv2_cats": () => stored(CATS),
    "POST /api/import/parse": () => ({ transactions: ROWS, metas: [], meta: META }),
  });
  renderView(<Import />);

  // "für" in Windows-1252. The bank sometimes writes the extension in upper case.
  const raw = new Uint8Array([0x66, 0xfc, 0x72]);
  const file = new File([raw], "umsatz-0000________0001-20261121.CSV");
  // jsdom's File has no `arrayBuffer()`.
  Object.defineProperty(file, "arrayBuffer", { value: async () => raw.buffer });
  fireEvent.change(await screen.findByLabelText("Dateien auswählen"), {
    target: { files: [file] },
  });

  await screen.findByText("Kreditkarte •••• 0001");
  const parses = sent.filter(({ url }) => url === "/api/import/parse");
  expect(parses).toHaveLength(1);
  expect(parses[0].body).toBe(raw.buffer);
  const [, init] = vi.mocked(fetch).mock.calls.find(([url]) => url === "/api/import/parse")!;
  expect(init?.headers).toEqual({ "Content-Type": "text/csv" });
  expect(screen.getByText("MUSTER BUCHHANDEL")).toBeInTheDocument();
  expect(screen.getAllByText("–")).toHaveLength(3);
});
