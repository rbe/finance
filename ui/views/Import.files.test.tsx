// id: ADR-0003
import { fireEvent, screen, waitFor } from "@testing-library/react";
import { expect, it } from "vitest";
import type {
  Category,
  ImportCommitRequest,
  ParseMeta,
  Transaction,
  TxMeta,
} from "../../shared/kernel/types.ts";
import { fakeServer, renderView, stored, type SentRequest } from "../testing/renderView.tsx";
import { Import } from "./Import.tsx";

// Picking files and building the preview. `Import.commit.test.tsx` covers
// "Alle importieren".

const CATS: Category[] = [
  { id: "other", label: "Sonstiges", icon: "Package", budgetCents: 0, color: "#999999" },
  { id: "haushalt", label: "Haushalt", icon: "Package", budgetCents: 0, color: "#3b82f6" },
];

const META: ParseMeta = {
  iban: "DE00100000000000000099",
  bank: "Muster Bank",
  openBal: null,
  closeBal: null,
};

const row = (i: number, extra: Partial<Transaction> = {}): Transaction => ({
  txId: `camt_${i}`,
  date: "2026-03-02",
  desc: `Buchung ${i}`,
  amountCents: -100 - i,
  ...extra,
});

const rows = (from: number, n: number) => Array.from({ length: n }, (_, i) => row(from + i));

/** What `POST /api/import/parse` answers for one file body. */
type ParseAnswer =
  | { transactions: Transaction[]; metas?: TxMeta[]; meta?: Partial<ParseMeta> }
  | { status: number; error: string };

const storeAll = (req: ImportCommitRequest) => ({
  added: req.transactions.length,
  skipped: 0,
  removed: 0,
  failures: [],
});

function serve(
  parses: Record<string, ParseAnswer>,
  commit: (req: ImportCommitRequest, call: number) => unknown = storeAll,
) {
  let commits = 0;
  const sent: SentRequest[] = fakeServer({
    "GET /api/kv/fdv2_cats": () => stored(CATS),
    "POST /api/import/parse": ({ body }) => {
      const answer = parses[String(body)];
      if ("error" in answer) {
        return Response.json({ error: answer.error }, { status: answer.status });
      }
      const { transactions, metas = [], meta } = answer;
      return { transactions, metas, meta: { ...META, ...meta } };
    },
    "POST /api/import/commit": ({ body }) => commit(body as ImportCommitRequest, ++commits),
  });
  return sent;
}

const sentTo = (sent: SentRequest[], url: string) => sent.filter((r) => r.url === url);

/** A file whose `text()` gives `body`: jsdom's File has no `text()`. */
function file(name: string, body: string, type = "text/xml"): File {
  const f = new File([body], name, { type });
  Object.defineProperty(f, "text", { value: async () => body });
  return f;
}

async function pick(...files: File[]) {
  fireEvent.change(await screen.findByLabelText("Dateien auswählen"), { target: { files } });
}

const noImportButton = () =>
  expect(screen.queryByRole("button", { name: "Alle importieren" })).not.toBeInTheDocument();

it("sends no file that is neither XML nor CSV to the server", async () => {
  const sent = serve({});
  renderView(<Import />);

  await pick(file("notiz.txt", "hallo", "text/plain"));

  // The page filters before any request; give a request time to show up.
  await new Promise((r) => setTimeout(r, 20));
  expect(sentTo(sent, "/api/import/parse")).toEqual([]);
  noImportButton();
});

it("names the file the server rejected and previews the other file", async () => {
  serve({
    "<gut/>": { transactions: rows(0, 2) },
    "<kaputt/>": { status: 400, error: "Keine CAMT-Datei" },
  });
  renderView(<Import />);

  await pick(file("gut.xml", "<gut/>"), file("kaputt.xml", "<kaputt/>"));

  expect(await screen.findByRole("alert")).toHaveTextContent("kaputt.xml: Keine CAMT-Datei");
  expect(screen.getByText("2 Transaktionen")).toBeInTheDocument();
  // One file was read, so the number of files stays hidden.
  expect(screen.queryByText("Dateien")).not.toBeInTheDocument();
});

it("shows only the error and no preview when every file fails", async () => {
  serve({ "<kaputt/>": { status: 500, error: "Parser abgestürzt" } });
  renderView(<Import />);

  await pick(file("kaputt.xml", "<kaputt/>"));

  expect(await screen.findByRole("alert")).toHaveTextContent("kaputt.xml: Parser abgestürzt");
  expect(screen.queryByText("Bank")).not.toBeInTheDocument();
  noImportButton();
});

it("lists a row that two files share once and counts both files", async () => {
  serve({
    "<a/>": { transactions: rows(0, 2) },
    // camt_1 is in both statements, as with overlapping export periods.
    "<b/>": { transactions: rows(1, 2) },
  });
  renderView(<Import />);

  await pick(file("a.xml", "<a/>"), file("b.xml", "<b/>"));

  await screen.findByText("3 Transaktionen");
  expect(screen.getAllByText("Buchung 1")).toHaveLength(1);
  expect(screen.getByText("Dateien").nextSibling).toHaveTextContent("2");
});

it("sums the skipped rows of all files", async () => {
  serve({
    "<a/>": {
      transactions: rows(0, 1),
      meta: { skippedNoDateCount: 1, skippedPendingCount: 1 },
    },
    "<b/>": { transactions: rows(1, 1), meta: { skippedNoDateCount: 2 } },
  });
  renderView(<Import />);

  await pick(file("a.xml", "<a/>"), file("b.xml", "<b/>"));

  await screen.findByText(
    "3 Buchungen ohne Datum wurden übersprungen. Sie lassen sich keinem Monat zuordnen.",
  );
  expect(
    screen.getByText(
      "1 vorgemerkte Buchung wurde übersprungen. Sie wird importiert, sobald die Bank sie bucht.",
    ),
  ).toBeInTheDocument();
});

it("shows the first 10 rows and says how many more the import takes", async () => {
  serve({ "<a/>": { transactions: rows(0, 12) } });
  renderView(<Import />);

  await pick(file("a.xml", "<a/>"));

  await screen.findByText("12 Transaktionen");
  expect(screen.getByText("Buchung 9")).toBeInTheDocument();
  expect(screen.queryByText("Buchung 10")).not.toBeInTheDocument();
  expect(screen.getByText("…und 2 weitere werden ebenfalls importiert")).toBeInTheDocument();
});

it("starts each category at the parser's suggestion and marks a direct debit", async () => {
  serve({
    "<a/>": {
      transactions: [row(0, { _mndtId: "MANDAT-1" }), row(1)],
      metas: [{ txId: "camt_0", catOverride: "haushalt", catSource: "auto" }],
    },
  });
  renderView(<Import />);

  await pick(file("a.xml", "<a/>"));

  const first = await screen.findByLabelText("Kategorie für Buchung 0");
  await waitFor(() => expect(first).toHaveValue("haushalt"));
  expect(screen.getByLabelText("Kategorie für Buchung 1")).toHaveValue("other");
  expect(screen.getAllByText("Lastschrift")).toHaveLength(1);
  expect(screen.getByTitle("MANDAT-1")).toBeInTheDocument();
});

it("takes files that are dropped on the zone", async () => {
  serve({ "<a/>": { transactions: rows(0, 1) } });
  renderView(<Import />);

  fireEvent.drop(await screen.findByText(/ablegen \(auch mehrere\)/), {
    dataTransfer: { files: [file("a.xml", "<a/>")] },
  });

  expect(await screen.findByText("1 Transaktion")).toBeInTheDocument();
});

it("stops after the failed batch, names the error, and keeps the preview", async () => {
  const sent = serve({ "<a/>": { transactions: rows(0, 2_500) } }, (req, call) => {
    if (call === 2) throw new TypeError("Failed to fetch");
    return storeAll(req);
  });
  renderView(<Import />);
  await pick(file("a.xml", "<a/>"));
  await screen.findByText("2500 Transaktionen");

  fireEvent.click(screen.getByRole("button", { name: "Alle importieren" }));

  expect(await screen.findByRole("alert")).toHaveTextContent(
    "Speichern fehlgeschlagen: Der Server antwortet nicht.",
  );
  // Batch 3 is not sent: committing again adds only what is missing.
  const commits = sentTo(sent, "/api/import/commit");
  expect(commits.map((c) => (c.body as ImportCommitRequest).transactions.length)).toEqual([
    1000, 1000,
  ]);
  expect(screen.getByText("2500 Transaktionen")).toBeInTheDocument();
  expect(screen.queryByText(/Transaktionen\s+importiert/)).not.toBeInTheDocument();
});

it("says what to do when the files hold no booking", async () => {
  serve({ "<a/>": { transactions: [], meta: { skippedPendingCount: 1 } } });
  renderView(<Import />);

  await pick(file("a.xml", "<a/>"));

  expect(await screen.findByText(/keine Buchung zum Importieren/)).toBeInTheDocument();
  expect(screen.getByText(/1 vorgemerkte Buchung wurde übersprungen/)).toBeInTheDocument();
  noImportButton();
});

it("shows why the categories did not load, and loads again", async () => {
  let broken = true;
  fakeServer({
    "GET /api/kv/fdv2_cats": () =>
      broken ? Response.json({ error: "Datei unlesbar" }, { status: 500 }) : stored(CATS),
  });
  renderView(<Import />, "en");

  expect(await screen.findByRole("alert")).toHaveTextContent("Not loaded: Datei unlesbar");
  broken = false;
  fireEvent.click(screen.getByRole("button", { name: "Load again" }));
  expect(await screen.findByLabelText("Choose files")).toBeInTheDocument();
});

it("names each file that is neither XML nor CSV", async () => {
  serve({ "<a/>": { transactions: rows(0, 1) } });
  renderView(<Import />);

  await pick(
    file("notiz.txt", "hallo", "text/plain"),
    file("bild.png", "x", "image/png"),
    file("a.xml", "<a/>"),
  );

  const alert = await screen.findByRole("alert");
  expect(alert).toHaveTextContent("notiz.txt: keine XML- oder CSV-Datei");
  expect(alert).toHaveTextContent("bild.png: keine XML- oder CSV-Datei");
  expect(await screen.findByText("1 Transaktion")).toBeInTheDocument();
});

it("says that the files are being read", async () => {
  serve({ "<a/>": { transactions: rows(0, 1) } });
  renderView(<Import />);

  await pick(file("a.xml", "<a/>"));

  expect(screen.getByRole("status")).toHaveTextContent("Dateien werden gelesen…");
  await screen.findByText("1 Transaktion");
  expect(screen.queryByText("Dateien werden gelesen…")).not.toBeInTheDocument();
});

it("focuses the summary after an import", async () => {
  serve({ "<a/>": { transactions: rows(0, 1) } });
  renderView(<Import />);
  await pick(file("a.xml", "<a/>"));

  fireEvent.click(await screen.findByRole("button", { name: "Alle importieren" }));

  await waitFor(async () =>
    expect(await screen.findByText(/1 Transaktion importiert/)).toHaveFocus(),
  );
});

it("names a payment method of the preview in English", async () => {
  serve({ "<a/>": { transactions: [row(0, { _payMethod: "Karte" })] } });
  renderView(<Import />, "en");

  fireEvent.change(await screen.findByLabelText("Choose files"), {
    target: { files: [file("a.xml", "<a/>")] },
  });

  expect(await screen.findByText("Card")).toBeInTheDocument();
});
