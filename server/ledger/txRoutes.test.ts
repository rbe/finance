// id: ADR-0017
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import express from "express";
import fs from "fs";
import os from "os";
import path from "path";
import type { AddressInfo } from "net";
import type { Server } from "http";
import type { ApiErrorBody, Transaction, TxMeta } from "../../shared/kernel/types.ts";

/**
 * Integration harness for the per-record transaction routes (ADR-0017).
 *
 * Mirrors `statsRoutes.test.ts`: `core/ledgerDataRoot.ts` holds module-scoped
 * state, so each test resets modules and points the ledger root at a fresh
 * temp dir. Month files are written straight to disk to model a realistic
 * pre-existing month; every assertion then goes through real HTTP.
 */
async function startTxServer(root: string) {
  vi.resetModules();
  const { setLedgerDataRoot } = await import("../core/ledgerDataRoot.ts");
  setLedgerDataRoot(root);
  fs.mkdirSync(root, { recursive: true });

  const { txRouter } = await import("./routes.ts");
  const { apiErrorHandler } = await import("../core/errorHandler.ts");

  const app = express();
  app.use(express.json());
  app.use("/api/tx", txRouter);
  // As in server/index.ts: a thrown error becomes JSON `{ error }`.
  app.use(apiErrorHandler);

  const server: Server = await new Promise((resolve) => {
    const s = app.listen(0, "127.0.0.1", () => resolve(s));
  });
  const { port } = server.address() as AddressInfo;
  return { server, baseUrl: `http://127.0.0.1:${port}` };
}

// ── Fixtures ─────────────────────────────────────────────────────────────────

const MONTH = "2026-03";

/** Money is integer cents (ADR-0016): −42,50 € → −4_250. */
const TX_A: Transaction = {
  txId: "camt_a",
  date: "2026-03-04",
  desc: "Supermarkt",
  amountCents: -4_250,
  _payMethod: "CARD",
  _cdtrNm: "REWE",
};

const TX_B: Transaction = {
  txId: "camt_b",
  date: "2026-03-11",
  desc: "Gehalt",
  amountCents: 200_000,
};

const META: TxMeta[] = [
  { txId: "camt_a", catOverride: "food", notes: "Wocheneinkauf" },
  { txId: "camt_b", catOverride: "income" },
];

function seedMonth(root: string): void {
  fs.writeFileSync(path.join(root, `tx_${MONTH}.json`), JSON.stringify([TX_A, TX_B], null, 2));
  fs.writeFileSync(path.join(root, `meta_${MONTH}.json`), JSON.stringify(META, null, 2));
}

const readTxFile = (root: string): Transaction[] =>
  JSON.parse(fs.readFileSync(path.join(root, `tx_${MONTH}.json`), "utf8")) as Transaction[];

const readMetaFile = (root: string): TxMeta[] =>
  JSON.parse(fs.readFileSync(path.join(root, `meta_${MONTH}.json`), "utf8")) as TxMeta[];

describe("per-record transaction routes (ADR-0017)", () => {
  let tmpDir: string;
  let server: Server;
  let baseUrl: string;

  beforeEach(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "finance-tx-routes-"));
    ({ server, baseUrl } = await startTxServer(tmpDir));
    seedMonth(tmpDir);
  });

  afterEach(() => {
    server.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  const post = (body: unknown, month = MONTH) =>
    fetch(`${baseUrl}/api/tx/${month}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });

  const patch = (txId: string, body: unknown, month = MONTH) =>
    fetch(`${baseUrl}/api/tx/${month}/${txId}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });

  const del = (txId: string, month = MONTH) =>
    fetch(`${baseUrl}/api/tx/${month}/${txId}`, { method: "DELETE" });

  const getMonth = async (month = MONTH): Promise<Transaction[]> => {
    const res = await fetch(`${baseUrl}/api/tx/${month}`);
    expect(res.status).toBe(200);
    return (await res.json()) as Transaction[];
  };

  // ── POST ───────────────────────────────────────────────────────────────────

  it("POST creates one row, returns 201 with it, and it appears in GET", async () => {
    const fresh: Transaction = {
      txId: "manual_1",
      date: "2026-03-20",
      desc: "Bäcker",
      amountCents: -350,
    };

    const res = await post(fresh);
    expect(res.status).toBe(201);
    expect(await res.json()).toEqual(fresh);

    const rows = await getMonth();
    expect(rows).toEqual([TX_A, TX_B, fresh]);
    // Pre-existing rows are untouched on disk, byte for byte.
    expect(readTxFile(tmpDir).slice(0, 2)).toEqual([TX_A, TX_B]);
    // Creating a bank row never invents a sidecar entry.
    expect(readMetaFile(tmpDir)).toEqual(META);
  });

  it("POST into a month with no file yet creates the month", async () => {
    const fresh: Transaction = {
      txId: "manual_new_month",
      date: "2026-05-02",
      desc: "Miete",
      amountCents: -95_000,
    };
    const res = await post(fresh, "2026-05");
    expect(res.status).toBe(201);
    expect(await getMonth("2026-05")).toEqual([fresh]);
  });

  it("POST with a duplicate txId returns 409 and does not touch the month", async () => {
    const before = fs.readFileSync(path.join(tmpDir, `tx_${MONTH}.json`), "utf8");

    const res = await post({ ...TX_A, desc: "Überschrieben?" });
    expect(res.status).toBe(409);
    const body = (await res.json()) as ApiErrorBody;
    expect(body.error).toContain("camt_a");

    expect(fs.readFileSync(path.join(tmpDir, `tx_${MONTH}.json`), "utf8")).toBe(before);
  });

  it.each([
    ["missing txId", { date: "2026-03-05", desc: "x", amountCents: -100 }, /txId/],
    [
      "float amountCents",
      { txId: "x", date: "2026-03-05", desc: "x", amountCents: -12.5 },
      /amountCents/,
    ],
    [
      "date in another month",
      { txId: "x", date: "2026-04-05", desc: "x", amountCents: -100 },
      /2026-03/,
    ],
    [
      "impossible date",
      { txId: "x", date: "2026-03-32", desc: "x", amountCents: -100 },
      /YYYY-MM-DD/,
    ],
    [
      "user intent on a bank row",
      {
        txId: "x",
        date: "2026-03-05",
        desc: "x",
        amountCents: -100,
        cat: "food",
      },
      /cat/,
    ],
  ])("POST rejects %s with 400 and an { error } body", async (_n, body, re) => {
    const res = await post(body);
    expect(res.status).toBe(400);
    const err = (await res.json()) as ApiErrorBody;
    expect(typeof err.error).toBe("string");
    expect(err.error).toMatch(re);
    expect(readTxFile(tmpDir)).toEqual([TX_A, TX_B]);
  });

  it("POST rejects a malformed month segment with 400", async () => {
    const res = await post(TX_A, "2026-3");
    expect(res.status).toBe(400);
  });

  // ── PATCH ──────────────────────────────────────────────────────────────────

  it("PATCH updates only the given fields and leaves everything else identical", async () => {
    const res = await patch("camt_a", { desc: "REWE Wocheneinkauf" });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ...TX_A, desc: "REWE Wocheneinkauf" });

    const rows = readTxFile(tmpDir);
    // Patched row: only `desc` moved; the CAMT metadata survived.
    expect(rows[0]).toEqual({ ...TX_A, desc: "REWE Wocheneinkauf" });
    // Sibling row byte-identical, order preserved.
    expect(rows[1]).toEqual(TX_B);
    // Sidecar untouched — a bank-row edit is not a meta edit.
    expect(readMetaFile(tmpDir)).toEqual(META);
  });

  it("PATCH accepts an in-month date change and an integer amountCents", async () => {
    const res = await patch("camt_a", {
      date: "2026-03-06",
      amountCents: -4_999,
    });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      ...TX_A,
      date: "2026-03-06",
      amountCents: -4_999,
    });
  });

  it("PATCH rejects a txId change with 400 and keeps the row", async () => {
    const res = await patch("camt_a", { txId: "camt_hijacked" });
    expect(res.status).toBe(400);
    const err = (await res.json()) as ApiErrorBody;
    expect(err.error).toMatch(/txId/);
    expect(readTxFile(tmpDir)).toEqual([TX_A, TX_B]);
  });

  it("PATCH echoing the unchanged txId is accepted", async () => {
    const res = await patch("camt_a", { txId: "camt_a", desc: "Neu" });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ...TX_A, desc: "Neu" });
  });

  it("PATCH refuses a cross-month date move with 400 (delete + create instead)", async () => {
    const res = await patch("camt_a", { date: "2026-04-04" });
    expect(res.status).toBe(400);
    const err = (await res.json()) as ApiErrorBody;
    expect(err.error).toMatch(/Monatswechsel/);
    // Neither the source month nor a target month file changed.
    expect(readTxFile(tmpDir)).toEqual([TX_A, TX_B]);
    expect(fs.existsSync(path.join(tmpDir, "tx_2026-04.json"))).toBe(false);
  });

  it("PATCH rejects a non-integer amountCents with 400", async () => {
    const res = await patch("camt_a", { amountCents: -42.5 });
    expect(res.status).toBe(400);
    expect(((await res.json()) as ApiErrorBody).error).toMatch(/amountCents/);
  });

  it("PATCH on an unknown txId returns 404", async () => {
    const res = await patch("camt_missing", { desc: "x" });
    expect(res.status).toBe(404);
    expect(((await res.json()) as ApiErrorBody).error).toMatch(/camt_missing/);
  });

  // ── DELETE ─────────────────────────────────────────────────────────────────

  it("DELETE removes the row and its meta sidecar entry, leaving siblings intact", async () => {
    const res = await del("camt_a");
    expect(res.status).toBe(204);

    expect(await getMonth()).toEqual([TX_B]);
    // Server-side pairing: no orphan annotation left behind, no extra round-trip.
    expect(readMetaFile(tmpDir)).toEqual([{ txId: "camt_b", catOverride: "income" }]);
  });

  it("DELETE on an unknown txId returns 404 and touches nothing", async () => {
    const res = await del("camt_missing");
    expect(res.status).toBe(404);
    expect(readTxFile(tmpDir)).toEqual([TX_A, TX_B]);
    expect(readMetaFile(tmpDir)).toEqual(META);
  });

  it('DELETE refuses "meta" as a txId so the sidecar paths stay unambiguous', async () => {
    const res = await del("meta");
    expect(res.status).toBe(400);
    expect(readTxFile(tmpDir)).toEqual([TX_A, TX_B]);
  });

  // ── Concurrency shape (the bug this replaces) ──────────────────────────────

  it("two single-record writers against one month keep both changes", async () => {
    // Client A loads the month, then stalls (user typing in a form).
    const staleSnapshot = await getMonth();
    expect(staleSnapshot).toHaveLength(2);

    // Client B creates a row and deletes another while A is still stale.
    const bTx: Transaction = {
      txId: "manual_b",
      date: "2026-03-15",
      desc: "B-Buchung",
      amountCents: -1_000,
    };
    expect((await post(bTx)).status).toBe(201);
    expect((await del("camt_b")).status).toBe(204);

    // Client A now submits its own single-record create. Under the old
    // whole-month PUT it would have sent `[...staleSnapshot, aTx]` — silently
    // resurrecting camt_b and dropping manual_b.
    const aTx: Transaction = {
      txId: "manual_a",
      date: "2026-03-18",
      desc: "A-Buchung",
      amountCents: -2_000,
    };
    expect((await post(aTx)).status).toBe(201);

    const rows = await getMonth();
    expect(rows.map((r) => r.txId)).toEqual(["camt_a", "manual_b", "manual_a"]);
    // B's delete stuck, A's create stuck, neither overwrote the other.
    expect(rows).toEqual([TX_A, bTx, aTx]);
  });

  it("interleaved patches to different rows of one month do not clobber each other", async () => {
    expect((await patch("camt_a", { desc: "A neu" })).status).toBe(200);
    expect((await patch("camt_b", { amountCents: 210_000 })).status).toBe(200);

    expect(await getMonth()).toEqual([
      { ...TX_A, desc: "A neu" },
      { ...TX_B, amountCents: 210_000 },
    ]);
  });
});

// ── :month must name a real calendar month ───────────────────────────────────

describe("month path segment validation", () => {
  let tmpDir: string;
  let server: Server;
  let baseUrl: string;

  beforeEach(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "finance-tx-month-"));
    ({ server, baseUrl } = await startTxServer(tmpDir));
  });

  afterEach(() => {
    server.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  /**
   * `/^\d{4}-\d{2}$/` accepted month 00 and 13-99. `PUT /api/tx/2026-13`
   * answered 200 and created `tx_2026-13.json`; because the dashboard defaults
   * to `months[0]` after `sort().reverse()`, the app then opened on a month
   * that does not exist.
   */
  const BAD_MONTHS = ["2026-00", "2026-13", "2026-99", "2026-1", "2026-013"];

  it.each(BAD_MONTHS)("rejects POST /api/tx/%s with 400", async (month) => {
    const res = await fetch(`${baseUrl}/api/tx/${month}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(TX_A),
    });
    expect(res.status).toBe(400);
    expect(((await res.json()) as ApiErrorBody).error).toBe(
      "Monat muss das Format YYYY-MM haben (z. B. 2026-09)",
    );
    // …and nothing reached disk, so the month never appears in GET /api/tx.
    expect(fs.existsSync(path.join(tmpDir, `tx_${month}.json`))).toBe(false);
  });

  it.each(BAD_MONTHS)("rejects GET /api/tx/%s with 400", async (month) => {
    expect((await fetch(`${baseUrl}/api/tx/${month}`)).status).toBe(400);
  });

  it.each(BAD_MONTHS)("rejects PATCH /api/tx/%s/meta/:txId with 400", async (month) => {
    const res = await fetch(`${baseUrl}/api/tx/${month}/meta/camt_a`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ catOverride: "food" }),
    });
    expect(res.status).toBe(400);
    expect(fs.existsSync(path.join(tmpDir, `meta_${month}.json`))).toBe(false);
  });

  it("never lists an invalid month in GET /api/tx", async () => {
    await fetch(`${baseUrl}/api/tx/2026-13`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(TX_A),
    });
    const body = (await (await fetch(`${baseUrl}/api/tx`)).json()) as {
      months: string[];
    };
    expect(body.months).not.toContain("2026-13");
  });

  it.each(["2026-01", "2026-09", "2026-10", "2026-12"])(
    "still accepts the real month %s",
    async (month) => {
      const res = await fetch(`${baseUrl}/api/tx/${month}`);
      expect(res.status).toBe(200);
      expect(await res.json()).toEqual([]);
    },
  );

  // The import was their only caller and now commits on the server
  // (ADR-0017 decision 2): no client can replace a whole month any more.
  it.each([`/api/tx/2026-03`, `/api/tx/2026-03/meta`])(
    "no longer routes the whole-month PUT %s",
    async (url) => {
      const res = await fetch(`${baseUrl}${url}`, {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify([]),
      });
      expect(res.status).toBe(404);
      expect(fs.readdirSync(tmpDir)).toEqual([]);
    },
  );
});

// ── Unreadable month files (ORGME-UNREADABLE-OVERWRITE) ──────────────────────
//
// A month file with one stray comma used to read as `[]`: GET showed an empty
// month, and the next single-row POST wrote `[]` + that row over it — two rows
// became one. It is now an error that names the file, and nothing is written.

describe("unreadable month files are errors, never empty", () => {
  let tmpDir: string;
  let server: Server;
  let baseUrl: string;
  let errorSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "finance-tx-unreadable-"));
    ({ server, baseUrl } = await startTxServer(tmpDir));
    seedMonth(tmpDir);
    errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
  });

  afterEach(() => {
    server.close();
    errorSpy.mockRestore();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  /** A hand edit gone wrong: one stray comma after the last row. */
  function breakFile(name: string): string {
    const file = path.join(tmpDir, name);
    const broken = fs.readFileSync(file, "utf8").replace(/\}\s*\]\s*$/, "},\n]");
    fs.writeFileSync(file, broken);
    return broken;
  }

  const send = (method: string, url: string, body?: unknown) =>
    fetch(`${baseUrl}${url}`, {
      method,
      headers: { "content-type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });

  it("GET answers 500 naming the file — not an empty month — and never the absolute path", async () => {
    breakFile(`tx_${MONTH}.json`);

    const res = await send("GET", `/api/tx/${MONTH}`);

    expect(res.status).toBe(500);
    const { error } = (await res.json()) as ApiErrorBody;
    expect(error).toContain(`tx_${MONTH}.json ist beschädigt`);
    expect(error).not.toContain(tmpDir);
  });

  it("a single-row POST refuses to write, and the month keeps every byte (old: 2 rows became 1)", async () => {
    const broken = breakFile(`tx_${MONTH}.json`);

    const res = await send("POST", `/api/tx/${MONTH}`, {
      txId: "manual_new",
      date: "2026-03-20",
      desc: "Neu",
      amountCents: -100,
    });

    expect(res.status).toBe(500);
    expect(fs.readFileSync(path.join(tmpDir, `tx_${MONTH}.json`), "utf8")).toBe(broken);
  });

  it("DELETE of a row whose sidecar is unreadable writes neither file", async () => {
    const brokenMeta = breakFile(`meta_${MONTH}.json`);

    const res = await send("DELETE", `/api/tx/${MONTH}/camt_a`);

    expect(res.status).toBe(500);
    expect(readTxFile(tmpDir)).toEqual([TX_A, TX_B]);
    expect(fs.readFileSync(path.join(tmpDir, `meta_${MONTH}.json`), "utf8")).toBe(brokenMeta);
  });
});

// ── Who set the category (ORGME-CAT-PROVENANCE) ──────────────────────────────
//
// The sidecar's `PATCH` is the path the booking form and the recategorise
// dialog use, so a category it sets without saying who set it is the owner's
// pick — `"manual"`, which no keyword edit recomputes.

describe("sidecar writes record who set the category", () => {
  let tmpDir: string;
  let server: Server;
  let baseUrl: string;

  beforeEach(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "finance-tx-catsource-"));
    ({ server, baseUrl } = await startTxServer(tmpDir));
    seedMonth(tmpDir);
  });

  afterEach(() => {
    server.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  const send = (method: string, url: string, body: unknown) =>
    fetch(`${baseUrl}${url}`, {
      method,
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });

  it("stores a PATCHed category as the owner's pick", async () => {
    const res = await send("PATCH", `/api/tx/${MONTH}/meta/camt_a`, {
      catOverride: "haushalt",
    });

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      txId: "camt_a",
      catOverride: "haushalt",
      catSource: "manual",
      notes: "Wocheneinkauf",
    });
    expect(readMetaFile(tmpDir)[0].catSource).toBe("manual");
  });

  it("keeps a catSource the body names", async () => {
    await send("PATCH", `/api/tx/${MONTH}/meta/camt_a`, {
      catOverride: "food",
      catSource: "auto",
    });

    expect(readMetaFile(tmpDir)[0]).toMatchObject({ catSource: "auto" });
  });

  it("leaves catSource alone when the PATCH does not touch the category", async () => {
    await send("PATCH", `/api/tx/${MONTH}/meta/camt_b`, { notes: "März" });

    expect(readMetaFile(tmpDir)[1]).toEqual({
      txId: "camt_b",
      catOverride: "income",
      notes: "März",
    });
  });

  it("rejects an unknown catSource, writing nothing", async () => {
    const before = fs.readFileSync(path.join(tmpDir, `meta_${MONTH}.json`), "utf8");

    const res = await send("PATCH", `/api/tx/${MONTH}/meta/camt_a`, {
      catOverride: "food",
      catSource: "user",
    });

    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({
      error: "catSource muss auto, rule oder manual sein",
    });
    expect(fs.readFileSync(path.join(tmpDir, `meta_${MONTH}.json`), "utf8")).toBe(before);
  });

  it.each([
    { notes: 5 },
    { hiddenFromStats: "ja" },
    { logicalMonth: "2026-13" },
    { catOverride: {} },
  ])("rejects %j and names the field", async (patch) => {
    const res = await send("PATCH", `/api/tx/${MONTH}/meta/camt_a`, patch);
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({
      error: `Ungültiger Wert im Feld ${Object.keys(patch)[0]}`,
    });
  });

  it("stores no key that is not a field", async () => {
    await send("PATCH", `/api/tx/${MONTH}/meta/camt_a`, { notes: "neu", amountCents: 1 });
    expect(readMetaFile(tmpDir)[0]).not.toHaveProperty("amountCents");
  });
});
