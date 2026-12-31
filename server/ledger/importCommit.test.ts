// id: ADR-0003
// id: ADR-0013
// id: ADR-0021
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import express from "express";
import fs from "fs";
import os from "os";
import path from "path";
import type { AddressInfo } from "net";
import type { Server } from "http";
import type {
  ImportCommitResponse,
  RecurringRule,
  Transaction,
  TxMeta,
} from "../../shared/kernel/types.ts";

/**
 * `POST /api/import/commit` (ADR-0003 decision 6). The browser used to merge
 * imports itself and kept only each row's category, so every recurring-rule
 * binding and logical month the parser computed was lost
 * (ORGME-IMPORT-BINDINGS): a salary booked on 2 March stayed a March row, and
 * February showed it as still expected on top of the booked one.
 */
async function startServer(root: string) {
  vi.resetModules();
  const { setLedgerDataRoot } = await import("../core/ledgerDataRoot.ts");
  setLedgerDataRoot(root);
  const { importRouter } = await import("./importRoutes.ts");
  const { apiErrorHandler } = await import("../core/errorHandler.ts");
  const app = express();
  app.use(express.json());
  app.use("/api/import", importRouter);
  app.use(apiErrorHandler);
  const server: Server = await new Promise((resolve) => {
    const s = app.listen(0, "127.0.0.1", () => resolve(s));
  });
  const { port } = server.address() as AddressInfo;
  return { server, baseUrl: `http://127.0.0.1:${port}` };
}

const SALARY_RULE: RecurringRule = {
  id: "rule_salary",
  label: "Gehalt",
  direction: "income",
  defaultCat: "gehalt",
  match: {
    counterpartyName: "arbeitgeber",
    descKey: "arbeitgeber ag",
    expectedAmountCents: 300_000,
    amountTolerancePct: 5,
    dateTolerance: 5,
  },
  schedule: { kind: "monthly", dayOfMonth: 28 },
  active: true,
  startMonth: "2026-01",
  logicalMonthPolicy: "scheduledMonth",
  deduplicateStats: true,
  projectFuture: true,
};

/** February's salary, booked on 2 March. */
const SALARY: Transaction = {
  txId: "camt_salary",
  date: "2026-03-02",
  desc: "Arbeitgeber AG",
  amountCents: 300_000,
  _dbtrNm: "Arbeitgeber AG",
};
const REWE: Transaction = {
  txId: "camt_rewe",
  date: "2026-03-05",
  desc: "REWE Markt",
  amountCents: -2_350,
};
const KIOSK: Transaction = {
  txId: "camt_kiosk",
  date: "2026-04-01",
  desc: "Kiosk",
  amountCents: -300,
};

describe("POST /api/import/commit", () => {
  let root: string;
  let server: Server;
  let baseUrl: string;

  const file = (name: string) => path.join(root, name);
  const readJson = <T>(name: string) => JSON.parse(fs.readFileSync(file(name), "utf8")) as T;
  const metaOf = (month: string) =>
    new Map(readJson<TxMeta[]>(`meta_${month}.json`).map((m) => [m.txId, m]));
  const commit = (body: unknown) =>
    fetch(`${baseUrl}/api/import/commit`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });

  beforeEach(async () => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), "finance-import-commit-"));
    vi.spyOn(console, "error").mockImplementation(() => {});
    fs.writeFileSync(
      file("fdv2_cat_rules.json"),
      JSON.stringify([{ cat: "lebensmittel", kw: ["rewe"] }]),
    );
    fs.writeFileSync(file("fdv2_recurring_rules.json"), JSON.stringify([SALARY_RULE]));
    ({ server, baseUrl } = await startServer(root));
  });

  afterEach(async () => {
    await new Promise<void>((r) => server.close(() => r()));
    fs.rmSync(root, { recursive: true, force: true });
    vi.doUnmock("./tx.ts");
    vi.restoreAllMocks();
  });

  it("stores each new row with its rule binding and logical month", async () => {
    const res = await commit({ transactions: [SALARY, REWE, KIOSK] });

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      added: 3,
      skipped: 0,
      removed: 0,
      failures: [],
    } satisfies ImportCommitResponse);
    expect(readJson("tx_2026-03.json")).toEqual([SALARY, REWE]);
    expect(readJson("tx_2026-04.json")).toEqual([KIOSK]);
    const march = metaOf("2026-03");
    expect(march.get("camt_salary")).toEqual({
      txId: "camt_salary",
      catOverride: "gehalt",
      catSource: "rule",
      seriesId: "rule_salary",
      logicalMonth: "2026-02",
    });
    expect(march.get("camt_rewe")).toEqual({
      txId: "camt_rewe",
      catOverride: "lebensmittel",
      catSource: "auto",
    });
    expect(metaOf("2026-04").get("camt_kiosk")).toEqual({
      txId: "camt_kiosk",
      catOverride: "other",
      catSource: "auto",
    });
  });

  it("skips rows already on disk and leaves their sidecar alone", async () => {
    fs.writeFileSync(file("tx_2026-03.json"), JSON.stringify([REWE]));
    const ownersPick: TxMeta = {
      txId: "camt_rewe",
      catOverride: "haushalt",
      catSource: "manual",
    };
    fs.writeFileSync(file("meta_2026-03.json"), JSON.stringify([ownersPick]));

    const res = await commit({ transactions: [REWE, SALARY] });

    expect(await res.json()).toEqual({
      added: 1,
      skipped: 1,
      removed: 0,
      failures: [],
    });
    expect(readJson("tx_2026-03.json")).toEqual([REWE, SALARY]);
    expect(metaOf("2026-03").get("camt_rewe")).toEqual(ownersPick);
  });

  it("stores the categories the owner changed in the preview as their picks", async () => {
    await commit({
      transactions: [SALARY, REWE],
      picks: { camt_rewe: "haushalt", camt_salary: "bonus" },
    });

    const march = metaOf("2026-03");
    expect(march.get("camt_rewe")).toEqual({
      txId: "camt_rewe",
      catOverride: "haushalt",
      catSource: "manual",
    });
    // The pick replaces the category only; the binding stays.
    expect(march.get("camt_salary")).toEqual({
      txId: "camt_salary",
      catOverride: "bonus",
      catSource: "manual",
      seriesId: "rule_salary",
      logicalMonth: "2026-02",
    });
  });

  it("recomputes the binding of a sidecar entry left by a failed commit, keeping its notes", async () => {
    fs.writeFileSync(
      file("meta_2026-03.json"),
      JSON.stringify([
        {
          txId: "camt_rewe",
          catOverride: "other",
          catSource: "auto",
          seriesId: "rule_gone",
          logicalMonth: "2026-02",
          notes: "Wocheneinkauf",
        },
      ] satisfies TxMeta[]),
    );

    await commit({ transactions: [REWE] });

    expect(metaOf("2026-03").get("camt_rewe")).toEqual({
      txId: "camt_rewe",
      catOverride: "lebensmittel",
      catSource: "auto",
      notes: "Wocheneinkauf",
    });
  });

  it("keeps the first of two identical bookings from two files", async () => {
    const res = await commit({ transactions: [REWE, REWE] });

    expect(await res.json()).toEqual({
      added: 1,
      skipped: 1,
      removed: 0,
      failures: [],
    });
    expect(readJson("tx_2026-03.json")).toEqual([REWE]);
  });

  it.each([
    [{}, "transactions (Array von Buchungen) erwartet"],
    [{ transactions: [] }, "Keine Buchungen zum Importieren"],
    [
      { transactions: [REWE, { ...KIOSK, amountCents: 1.5 }] },
      "Buchung 2: amountCents muss eine ganze Zahl in Cent sein",
    ],
    [
      { transactions: [{ ...REWE, cat: "haushalt" }] },
      'Buchung 1: Unbekanntes Feld "cat" — Nutzerangaben gehören in das TxMeta-Sidecar',
    ],
    [{ transactions: [REWE], picks: { camt_rewe: 7 } }, "picks: jede Kategorie muss ein Text sein"],
  ])("answers %j with 400 and writes nothing", async (body, error) => {
    const res = await commit(body);

    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error });
    expect(fs.readdirSync(root).filter((f) => /^(tx|meta)_/.test(f))).toEqual([]);
  });

  it("reports an unreadable month by name and still writes the others", async () => {
    fs.writeFileSync(file("tx_2026-03.json"), '[{"txId": "x",]');

    const res = await commit({ transactions: [REWE, KIOSK] });

    expect(res.status).toBe(200);
    const body = (await res.json()) as ImportCommitResponse;
    expect(body.added).toBe(1);
    expect(body.failures).toHaveLength(1);
    expect(body.failures[0].month).toBe("2026-03");
    expect(body.failures[0].error).toContain("tx_2026-03.json");
    expect(fs.readFileSync(file("tx_2026-03.json"), "utf8")).toBe('[{"txId": "x",]');
    expect(fs.existsSync(file("meta_2026-03.json"))).toBe(false);
    expect(readJson("tx_2026-04.json")).toEqual([KIOSK]);
  });

  it("answers an unreadable rule file with a 500 naming it, before writing anything", async () => {
    fs.writeFileSync(file("fdv2_cat_rules.json"), "[{");

    const res = await commit({ transactions: [REWE] });

    expect(res.status).toBe(500);
    expect(((await res.json()) as { error: string }).error).toContain("fdv2_cat_rules.json");
    expect(fs.existsSync(file("tx_2026-03.json"))).toBe(false);
  });

  it("writes the sidecar before the month, so committing again completes a failed month", async () => {
    // The month write fails after the sidecar landed (a full disk, say).
    await new Promise<void>((r) => server.close(() => r()));
    vi.doMock("./tx.ts", async (importOriginal) => ({
      ...(await importOriginal<typeof import("./tx.ts")>()),
      writeTxMonth: () => {
        throw new Error("ENOSPC: no space left on device");
      },
    }));
    ({ server, baseUrl } = await startServer(root));

    const failed = (await (
      await commit({ transactions: [SALARY] })
    ).json()) as ImportCommitResponse;

    expect(failed).toEqual({
      added: 0,
      skipped: 0,
      removed: 0,
      failures: [{ month: "2026-03", error: "Interner Serverfehler" }],
    });
    expect(fs.existsSync(file("tx_2026-03.json"))).toBe(false);
    expect(metaOf("2026-03").get("camt_salary")?.seriesId).toBe("rule_salary");

    // The disk has room again: the same commit adds the row, and its
    // sidecar entry is the one already written, not a second one.
    await new Promise<void>((r) => server.close(() => r()));
    vi.doUnmock("./tx.ts");
    ({ server, baseUrl } = await startServer(root));

    const retried = await commit({ transactions: [SALARY] });

    expect(await retried.json()).toEqual({
      added: 1,
      skipped: 0,
      removed: 0,
      failures: [],
    });
    expect(readJson("tx_2026-03.json")).toEqual([SALARY]);
    expect(readJson<TxMeta[]>("meta_2026-03.json")).toHaveLength(1);
  });

  // ADR-0021 decision 7: rows the bank cancelled are deleted with the import.
  it("deletes the rows of remove with their sidecar entries, after adding", async () => {
    await commit({ transactions: [SALARY, REWE] });

    const res = await commit({
      transactions: [KIOSK],
      remove: [
        { month: "2026-03", txId: "camt_rewe" },
        { month: "2026-03", txId: "camt_gone" },
      ],
    });

    expect(await res.json()).toEqual({
      added: 1,
      skipped: 0,
      removed: 1,
      failures: [],
    } satisfies ImportCommitResponse);
    expect(readJson("tx_2026-03.json")).toEqual([SALARY]);
    expect(metaOf("2026-03").has("camt_rewe")).toBe(false);
    expect(readJson("tx_2026-04.json")).toEqual([KIOSK]);
  });

  it("deletes a row that one file of the import adds and another cancels", async () => {
    const res = await commit({
      transactions: [REWE],
      remove: [{ month: "2026-03", txId: "camt_rewe" }],
    });
    expect(await res.json()).toMatchObject({ added: 1, removed: 1 });
    expect(readJson("tx_2026-03.json")).toEqual([]);
  });

  it("accepts a commit with only rows to remove, and refuses a bad remove list", async () => {
    await commit({ transactions: [REWE] });
    const only = await commit({
      transactions: [],
      remove: [{ month: "2026-03", txId: "camt_rewe" }],
    });
    expect(await only.json()).toMatchObject({ added: 0, removed: 1 });

    for (const remove of [
      "camt_rewe",
      [{ month: "März", txId: "camt_rewe" }],
      [{ month: "2026-03", txId: "" }],
      [null],
    ]) {
      const bad = await commit({ transactions: [REWE], remove });
      expect(bad.status, JSON.stringify(remove)).toBe(400);
      expect(((await bad.json()) as { error: string }).error).toBe(
        "remove muss eine Liste von { month, txId } sein",
      );
    }
    const empty = await commit({ transactions: [], remove: [] });
    expect(empty.status).toBe(400);
  });
});
