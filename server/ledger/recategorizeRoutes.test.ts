// id: ADR-0013
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { MockInstance } from "vitest";
import express from "express";
import fs from "fs";
import os from "os";
import path from "path";
import { inspect } from "util";
import type { AddressInfo } from "net";
import type { Server } from "http";
import type { Transaction, TxMeta } from "../../shared/kernel/types.ts";

/**
 * `POST /api/recategorize` recomputes `catOverride` for every month from the
 * KV rules and rewrites the meta sidecars (ADR-0013).
 *
 * Its failure used to answer `500` with the exception's own message, and a
 * file-system error quotes paths under the data root — which the global
 * write-error alert then showed. A thrown error now goes to the global handler
 * like everywhere else: logged in full, answered with generic copy
 * (ADR-0004 decision 10).
 */
async function startServer(root: string) {
  vi.resetModules();
  const { setLedgerDataRoot } = await import("../core/ledgerDataRoot.ts");
  setLedgerDataRoot(root);
  fs.mkdirSync(root, { recursive: true });

  const { kvSet } = await import("../core/kv.ts");
  const { recategorizeRouter } = await import("./recategorizeRoutes.ts");
  const { apiErrorHandler } = await import("../core/errorHandler.ts");
  const app = express();
  app.use(express.json());
  app.use("/api/recategorize", recategorizeRouter);
  app.use(apiErrorHandler);

  const server: Server = await new Promise((resolve) => {
    const s = app.listen(0, "127.0.0.1", () => resolve(s));
  });
  const { port } = server.address() as AddressInfo;
  return { server, baseUrl: `http://127.0.0.1:${port}`, kvSet };
}

const SEPTEMBER: Transaction[] = [
  { txId: "tx_1", date: "2026-09-03", desc: "REWE Markt", amountCents: -2_350 },
];

describe("POST /api/recategorize", () => {
  let tmpDir: string;
  let server: Server;
  let baseUrl: string;
  let errorSpy: MockInstance<typeof console.error>;

  beforeEach(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "finance-recategorize-"));
    errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    vi.spyOn(console, "log").mockImplementation(() => {});
    let kvSet: (key: string, value: string) => void;
    ({ server, baseUrl, kvSet } = await startServer(tmpDir));
    kvSet("fdv2_cat_rules", JSON.stringify([{ cat: "lebensmittel", kw: ["REWE"] }]));
    fs.writeFileSync(path.join(tmpDir, "tx_2026-09.json"), JSON.stringify(SEPTEMBER));
  });

  afterEach(async () => {
    await new Promise<void>((r) => server.close(() => r()));
    fs.rmSync(tmpDir, { recursive: true, force: true });
    vi.restoreAllMocks();
  });

  const recategorize = () => fetch(`${baseUrl}/api/recategorize`, { method: "POST" });

  it("writes the recomputed category into the month's meta sidecar", async () => {
    const res = await recategorize();

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ updated: 1, months: 1, kept: 0 });
    const meta = JSON.parse(
      fs.readFileSync(path.join(tmpDir, "meta_2026-09.json"), "utf8"),
    ) as TxMeta[];
    expect(meta).toEqual([{ txId: "tx_1", catOverride: "lebensmittel", catSource: "auto" }]);
  });

  it("answers a failed write with generic copy and logs the path-quoting error", async () => {
    // A directory where the sidecar belongs: the atomic rename fails with
    // EISDIR, and that message names both paths under the data root.
    fs.mkdirSync(path.join(tmpDir, "meta_2026-09.json"));

    const res = await recategorize();

    expect(res.status).toBe(500);
    const text = await res.text();
    expect(JSON.parse(text)).toEqual({ error: "Interner Serverfehler" });
    expect(text).not.toContain(tmpDir);
    const logged = errorSpy.mock.calls
      .map((args) => args.map((a) => inspect(a)).join(" "))
      .join("\n");
    expect(logged).toContain("meta_2026-09.json");
  });
});

// ── Only automatic categories are recomputed (ORGME-CAT-PROVENANCE) ─────────
//
// Every keyword add, remove or reorder in the settings view runs this route.
// It used to rewrite every category that differed from the keyword result:
// a subscription the owner had filed under `sub` by hand went back to `other`
// the next time any keyword changed.

describe("POST /api/recategorize keeps categories it did not set", () => {
  let tmpDir: string;
  let server: Server;
  let baseUrl: string;

  const TXS: Transaction[] = [
    {
      txId: "t_rewe",
      date: "2026-09-03",
      desc: "REWE Markt",
      amountCents: -2_350,
    },
    {
      txId: "t_spotify",
      date: "2026-09-05",
      desc: "Spotify AB",
      amountCents: -1_099,
    },
    {
      txId: "t_rent",
      date: "2026-09-01",
      desc: "Hausverwaltung",
      amountCents: -95_000,
    },
    {
      txId: "t_old",
      date: "2026-09-09",
      desc: "Baeckerei Kamps",
      amountCents: -480,
    },
    {
      txId: "t_new",
      date: "2026-09-12",
      desc: "REWE City",
      amountCents: -1_200,
    },
  ];
  const METAS: TxMeta[] = [
    // Set by the keyword rules while `edeka` still pointed at `lebensmittel`.
    { txId: "t_rewe", catOverride: "other", catSource: "auto" },
    { txId: "t_spotify", catOverride: "sub", catSource: "manual" },
    {
      txId: "t_rent",
      catOverride: "wohnen",
      catSource: "rule",
      seriesId: "rule_rent",
    },
    // No catSource: written before the field existed and not labelled yet.
    { txId: "t_old", catOverride: "lebensmittel" },
    // `t_new` has no sidecar entry at all.
  ];

  beforeEach(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "finance-recat-source-"));
    vi.spyOn(console, "log").mockImplementation(() => {});
    let kvSet: (key: string, value: string) => void;
    ({ server, baseUrl, kvSet } = await startServer(tmpDir));
    kvSet("fdv2_cat_rules", JSON.stringify([{ cat: "lebensmittel", kw: ["rewe"] }]));
    fs.writeFileSync(path.join(tmpDir, "tx_2026-09.json"), JSON.stringify(TXS));
    fs.writeFileSync(path.join(tmpDir, "meta_2026-09.json"), JSON.stringify(METAS));
  });

  afterEach(async () => {
    await new Promise<void>((r) => server.close(() => r()));
    fs.rmSync(tmpDir, { recursive: true, force: true });
    vi.restoreAllMocks();
  });

  it("recomputes automatic and uncategorised rows, and keeps the rest untouched", async () => {
    const res = await fetch(`${baseUrl}/api/recategorize`, { method: "POST" });

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ updated: 2, months: 1, kept: 3 });
    const byId = new Map(
      (JSON.parse(fs.readFileSync(path.join(tmpDir, "meta_2026-09.json"), "utf8")) as TxMeta[]).map(
        (m) => [m.txId, m],
      ),
    );
    expect(byId.get("t_rewe")).toEqual({
      txId: "t_rewe",
      catOverride: "lebensmittel",
      catSource: "auto",
    });
    expect(byId.get("t_new")).toEqual({
      txId: "t_new",
      catOverride: "lebensmittel",
      catSource: "auto",
    });
    // The keyword result for these is `other`; none of them may become it.
    expect(byId.get("t_spotify")).toEqual(METAS[1]);
    expect(byId.get("t_rent")).toEqual(METAS[2]);
    expect(byId.get("t_old")).toEqual(METAS[3]);
  });
});
