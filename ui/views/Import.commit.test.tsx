// id: ADR-0003
// id: ADR-0021
import { fireEvent, screen } from "@testing-library/react";
import { expect, it } from "vitest";
import type {
  CancelledStoredTx,
  Category,
  ImportCommitRequest,
  ImportCommitResponse,
  ParseMeta,
  Transaction,
  TxMeta,
} from "../../shared/kernel/types.ts";
import { fakeServer, renderView, stored } from "../testing/renderView.tsx";
import { Import } from "./Import.tsx";

// "Alle importieren" hands the preview to the server, which stores the parsed
// sidecar itself. These tests pin what the page sends and what it reports.

const CATS: Category[] = ["other", "gehalt", "haushalt"].map((id) => ({
  id,
  label: id,
  icon: "Package",
  budgetCents: 0,
  color: "#999999",
}));

const META: ParseMeta = {
  iban: "DE00100000000000000099",
  bank: "Muster Bank",
  openBal: null,
  closeBal: null,
};

const rows = (n: number): Transaction[] =>
  Array.from({ length: n }, (_, i) => ({
    txId: `camt_${i}`,
    date: "2026-03-02",
    desc: `Buchung ${i}`,
    amountCents: -100 - i,
  }));

const autoMetas = (txs: Transaction[]): TxMeta[] =>
  txs.map(({ txId }) => ({ txId, catOverride: "other", catSource: "auto" }));

const storeAll = (req: ImportCommitRequest): ImportCommitResponse => ({
  added: req.transactions.length,
  skipped: 0,
  removed: req.remove?.length ?? 0,
  failures: [],
});

function serve(
  transactions: Transaction[],
  metas: TxMeta[],
  answer: (req: ImportCommitRequest) => ImportCommitResponse = storeAll,
  meta: ParseMeta = META,
) {
  const sent = fakeServer({
    "GET /api/kv/fdv2_cats": () => stored(CATS),
    "POST /api/import/parse": () => ({ transactions, metas, meta }),
    "POST /api/import/commit": ({ body }) => answer(body as ImportCommitRequest),
  });
  return () =>
    sent
      .filter(({ url }) => url === "/api/import/commit")
      .map(({ body }) => body as ImportCommitRequest);
}

async function previewOneFile(language: "de" | "en" = "de") {
  renderView(<Import />, language);
  const file = new File(["<Document/>"], "konto.xml", { type: "text/xml" });
  // jsdom's File has no `text()`.
  Object.defineProperty(file, "text", { value: async () => "<Document/>" });
  fireEvent.change(
    await screen.findByLabelText(language === "de" ? "Dateien auswählen" : "Choose files"),
    { target: { files: [file] } },
  );
  return screen.findByRole("button", {
    name: language === "de" ? "Alle importieren" : "Import all",
  });
}

const importAll = () => fireEvent.click(screen.getByRole("button", { name: "Alle importieren" }));

const CANCELLED: CancelledStoredTx = {
  month: "2026-03",
  txId: "depot_aaa",
  date: "2026-03-05",
  amountCents: 120_000,
  desc: "Einzahlung vom Referenzkonto",
};
const WITH_CANCELLED: ParseMeta = { ...META, cancelledStored: [CANCELLED] };

it("sends every previewed row and only the category the owner changed", async () => {
  const txs = rows(3);
  const commits = serve(txs, [
    {
      txId: "camt_0",
      catOverride: "gehalt",
      catSource: "rule",
      seriesId: "rule_salary",
      logicalMonth: "2026-02",
    },
    ...autoMetas(txs.slice(1)),
  ]);
  await previewOneFile();

  fireEvent.change(screen.getByLabelText("Kategorie für Buchung 1"), {
    target: { value: "haushalt" },
  });
  importAll();

  expect(await screen.findByText(/3 Transaktionen\s+importiert/)).toBeInTheDocument();
  expect(commits()).toEqual([{ transactions: txs, picks: { camt_1: "haushalt" } }]);
});

it("commits a long import in batches of 1,000 rows", async () => {
  const txs = rows(2_500);
  const commits = serve(txs, autoMetas(txs));
  await previewOneFile();

  importAll();

  await screen.findByText(/2500 Transaktionen\s+importiert/);
  expect(commits().map((c) => c.transactions.length)).toEqual([1000, 1000, 500]);
  expect(commits().flatMap((c) => c.transactions)).toEqual(txs);
});

it("names a month the server could not write and keeps the preview", async () => {
  const txs = rows(2);
  serve(txs, autoMetas(txs), () => ({
    added: 0,
    skipped: 0,
    removed: 0,
    failures: [{ month: "2026-03", error: "Die Datei finance/tx_2026-03.json ist beschädigt" }],
  }));
  await previewOneFile();

  importAll();

  expect(await screen.findByRole("alert")).toHaveTextContent(
    "Speichern fehlgeschlagen (2026-03): Die Datei finance/tx_2026-03.json ist beschädigt",
  );
  expect(screen.getByRole("button", { name: "Alle importieren" })).toBeInTheDocument();
});

it("lists a cancelled stored row ticked and sends it for removal", async () => {
  const commits = serve(rows(1), [], storeAll, WITH_CANCELLED);
  await previewOneFile();

  expect(screen.getByRole("checkbox", { name: /Einzahlung vom Referenzkonto/ })).toBeChecked();
  importAll();

  await screen.findByText(/1 Transaktion importiert, 1 stornierte entfernt/);
  expect(commits()).toHaveLength(1);
  expect(commits()[0].remove).toEqual([{ month: "2026-03", txId: "depot_aaa" }]);
});

it("keeps a cancelled row the owner unticks", async () => {
  const commits = serve(rows(1), [], storeAll, WITH_CANCELLED);
  await previewOneFile();

  fireEvent.click(screen.getByRole("checkbox", { name: /Einzahlung vom Referenzkonto/ }));
  importAll();

  await screen.findByText(/1 Transaktion importiert/);
  expect(commits()[0].remove).toBeUndefined();
});

it("removes cancelled rows when the export brings no new row", async () => {
  const commits = serve([], [], storeAll, WITH_CANCELLED);
  await previewOneFile();

  importAll();

  await screen.findByText(/0 Transaktionen importiert, 1 stornierte entfernt/);
  expect(commits()).toEqual([
    { picks: {}, remove: [{ month: "2026-03", txId: "depot_aaa" }], transactions: [] },
  ]);
});

it("previews and imports in English", async () => {
  serve(rows(2), []);
  fireEvent.click(await previewOneFile("en"));

  expect(await screen.findByText("2 transactions imported")).toBeInTheDocument();
});
