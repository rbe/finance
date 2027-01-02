// id: ADR-0014
// id: ADR-0008
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import express from "express";
import fs from "fs";
import os from "os";
import path from "path";
import type { AddressInfo } from "net";
import type { Server } from "http";
import type { RecurringRule, Transaction, TxMeta } from "../../shared/kernel/types.ts";

/**
 * Rule CRUD, rematch, and the Abo keys of `/api/recurring`.
 * These routes write `meta_*.json` and KV keys that the stats read, so a
 * wrong status or a binding that stays behind changes the owner's numbers.
 * `recurringRoutes.test.ts` covers the categories the routes write.
 */
async function startServer(root: string) {
  vi.resetModules();
  const { setLedgerDataRoot } = await import("../core/ledgerDataRoot.ts");
  setLedgerDataRoot(root);
  fs.mkdirSync(root, { recursive: true });

  const { recurringRouter } = await import("./recurringRoutes.ts");
  const { apiErrorHandler } = await import("../core/errorHandler.ts");
  const kv = await import("../core/kv.ts");
  const app = express();
  app.use(express.json());
  app.use("/api/recurring", recurringRouter);
  app.use(apiErrorHandler);

  const server: Server = await new Promise((resolve) => {
    const s = app.listen(0, "127.0.0.1", () => resolve(s));
  });
  const { port } = server.address() as AddressInfo;
  return { server, baseUrl: `http://127.0.0.1:${port}`, kvGet: kv.kvGet };
}

const MONTH = "2026-08";

const TXS: Transaction[] = [
  {
    txId: "u1",
    date: "2026-08-15",
    desc: "Beitrag Verein",
    amountCents: -12_300,
  },
  { txId: "r1", date: "2026-08-04", desc: "REWE Markt", amountCents: -2_350 },
];

const RULE_INPUT = {
  label: "Beitrag",
  direction: "expense",
  defaultCat: "family",
  match: {
    descKey: "beitrag verein",
    expectedAmountCents: -12_300,
    amountTolerancePct: 5,
    dateTolerance: 5,
  },
  schedule: { kind: "monthly", dayOfMonth: 15 },
  active: true,
  startMonth: "2026-01",
  logicalMonthPolicy: "calendar",
  deduplicateStats: true,
  projectFuture: false,
} as const;

const RULE_GONE = "Regel nicht gefunden — vermutlich zwischenzeitlich gelöscht";

describe("recurring rule CRUD and rematch", () => {
  let tmpDir: string;
  let server: Server;
  let baseUrl: string;
  let kvGet: (key: string) => string | undefined;

  const metaPath = () => path.join(tmpDir, `meta_${MONTH}.json`);
  const readMeta = () =>
    new Map((JSON.parse(fs.readFileSync(metaPath(), "utf8")) as TxMeta[]).map((m) => [m.txId, m]));

  const send = (method: string, url: string, body?: unknown) =>
    fetch(`${baseUrl}/api/recurring${url}`, {
      method,
      headers: { "content-type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });

  const createRule = async (input: object = RULE_INPUT) => {
    const res = await send("POST", "/rules", input);
    expect(res.status).toBe(200);
    return (await res.json()) as RecurringRule;
  };

  beforeEach(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "finance-recurring-crud-"));
    ({ server, baseUrl, kvGet } = await startServer(tmpDir));
    fs.writeFileSync(path.join(tmpDir, `tx_${MONTH}.json`), JSON.stringify(TXS));
  });

  afterEach(async () => {
    await new Promise<void>((r) => server.close(() => r()));
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it("lists no rule on an empty data root", async () => {
    const res = await send("GET", "/rules");
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual([]);
  });

  it("stores a posted rule with a server id and lists it", async () => {
    const rule = await createRule();

    expect(rule.id).toMatch(/^rule_\d+_[a-z0-9]+$/);
    expect(rule).toMatchObject({ label: "Beitrag", direction: "expense" });
    const listed = (await (await send("GET", "/rules")).json()) as unknown;
    expect(listed).toEqual([rule]);
    expect(JSON.parse(kvGet("fdv2_recurring_rules")!)).toEqual([rule]);
  });

  it("binds the matching row to the new rule and leaves the others unbound", async () => {
    const rule = await createRule();

    const meta = readMeta();
    expect(meta.get("u1")?.seriesId).toBe(rule.id);
    // The "calendar" policy keeps the booking in its own month.
    expect(meta.get("u1")?.logicalMonth).toBeUndefined();
    expect(meta.get("r1")).toBeUndefined();
  });

  it.each([
    ["no label", { label: " " }, "label required"],
    ["a wrong direction", { direction: "both" }, "direction must be income|expense"],
    ["a wrong schedule", { schedule: { kind: "daily" } }, "schedule invalid"],
    ["a wrong month policy", { logicalMonthPolicy: "fiscal" }, "logicalMonthPolicy invalid"],
    [
      "an amount in euros",
      { match: { ...RULE_INPUT.match, expectedAmountCents: -123.5 } },
      "match.expectedAmountCents must be an integer number of cents",
    ],
  ])("rejects a rule with %s and stores nothing", async (_case, patch, error) => {
    const res = await send("POST", "/rules", { ...RULE_INPUT, ...patch });

    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error });
    expect(kvGet("fdv2_recurring_rules")).toBeUndefined();
    expect(fs.existsSync(metaPath())).toBe(false);
  });

  it("merges a patch into the rule and keeps its id and the other match fields", async () => {
    const rule = await createRule();

    const res = await send("PATCH", `/rules/${rule.id}`, {
      id: "rule_other",
      label: "Beitrag Verein",
      match: { dateTolerance: 3 },
    });

    expect(res.status).toBe(200);
    const next = (await res.json()) as RecurringRule;
    expect(next.id).toBe(rule.id);
    expect(next.label).toBe("Beitrag Verein");
    expect(next.match).toEqual({ ...rule.match, dateTolerance: 3 });
  });

  it("removes the IBAN and the sum of the month when a patch empties them", async () => {
    const rule = await createRule();
    const patch = (match: object) => send("PATCH", `/rules/${rule.id}`, { match });
    await patch({ counterpartyIban: "DE8", amountIsPeriodSum: true });

    const res = await patch({ counterpartyIban: "", amountIsPeriodSum: false });

    const next = (await res.json()) as RecurringRule;
    expect(next.match).not.toHaveProperty("counterpartyIban");
    expect(next.match).not.toHaveProperty("amountIsPeriodSum");
  });

  it("answers 404 with the German text when a patched rule is gone", async () => {
    const res = await send("PATCH", "/rules/rule_gone", { label: "x" });

    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: RULE_GONE });
    expect(kvGet("fdv2_recurring_rules")).toBeUndefined();
  });

  it("unbinds a row when a patch deactivates its rule", async () => {
    const rule = await createRule();

    await send("PATCH", `/rules/${rule.id}`, { active: false });

    const u1 = readMeta().get("u1")!;
    expect(u1.seriesId).toBeUndefined();
    expect(u1.logicalMonth).toBeUndefined();
  });

  it("deletes a rule with 204 and clears its binding and stats flags from the sidecar", async () => {
    const rule = await createRule();
    // A row the rule had hidden keeps no hidden flag once the rule is gone.
    const metas = [...readMeta().values()].map((m) =>
      m.txId === "u1" ? { ...m, hiddenFromStats: true, hiddenReason: "deduplicated" } : m,
    );
    fs.writeFileSync(metaPath(), JSON.stringify(metas));

    const res = await send("DELETE", `/rules/${rule.id}`);

    expect(res.status).toBe(204);
    expect(JSON.parse(kvGet("fdv2_recurring_rules")!)).toEqual([]);
    // No keyword names the booking, so its category is the fallback category.
    expect(readMeta().get("u1")).toEqual({
      txId: "u1",
      catOverride: "other",
      catSource: "auto",
    });
  });

  it("answers 404 with the German text when a deleted rule is gone", async () => {
    const res = await send("DELETE", "/rules/rule_gone");

    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: RULE_GONE });
  });

  it("rematches a rule and counts the rows it bound again", async () => {
    const rule = await createRule();
    // A sidecar that lost the binding, as after a reimport.
    fs.writeFileSync(metaPath(), JSON.stringify([]));

    const res = await send("POST", `/rules/${rule.id}/rematch`);

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ updated: 1 });
    expect(readMeta().get("u1")?.seriesId).toBe(rule.id);

    const again = await send("POST", `/rules/${rule.id}/rematch`);
    expect(await again.json()).toEqual({ updated: 0 });
  });

  it("answers 404 for the rematch of an unknown rule", async () => {
    const res = await send("POST", "/rules/rule_gone/rematch");

    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: "rule not found" });
  });

  it("rejects a rule from detection without a key or with a wrong direction", async () => {
    const noKey = await send("POST", "/rules/from-detection", {});
    expect(noKey.status).toBe(400);
    expect(await noKey.json()).toEqual({
      error: "key fehlt — bitte ein Abo auswählen",
    });

    const wrongDirection = await send("POST", "/rules/from-detection", {
      key: "beitrag verein",
      direction: "both",
    });
    expect(wrongDirection.status).toBe(400);
    expect(await wrongDirection.json()).toEqual({
      error: "Richtung muss „expense“ oder „income“ sein",
    });
    expect(kvGet("fdv2_recurring_rules")).toBeUndefined();
  });

  it("answers 404 when detection does not find the key, and stores no rule", async () => {
    // One booking is not a series.
    const res = await send("POST", "/rules/from-detection", {
      key: "beitrag verein",
    });

    expect(res.status).toBe(404);
    expect(kvGet("fdv2_recurring_rules")).toBeUndefined();
  });
});

describe("Abo keys: ignore, reminder, recategorize", () => {
  let tmpDir: string;
  let server: Server;
  let baseUrl: string;
  let kvGet: (key: string) => string | undefined;

  const post = (url: string, body: unknown) =>
    fetch(`${baseUrl}/api/recurring${url}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });

  beforeEach(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "finance-recurring-abo-"));
    ({ server, baseUrl, kvGet } = await startServer(tmpDir));
  });

  afterEach(async () => {
    await new Promise<void>((r) => server.close(() => r()));
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it("toggles an Abo key in and out of the ignore list", async () => {
    const first = await post("/ignore", { key: "spotify ab" });
    expect(await first.json()).toEqual({
      ignored: ["spotify ab"],
      active: true,
    });
    await post("/ignore", { key: "netflix" });

    const second = await post("/ignore", { key: "spotify ab" });
    expect(await second.json()).toEqual({
      ignored: ["netflix"],
      active: false,
    });
    expect(JSON.parse(kvGet("fdv2_abo_ignored")!)).toEqual(["netflix"]);
  });

  it("sets and clears a cancellation reminder", async () => {
    const set = await post("/reminder", {
      key: "spotify ab",
      date: "2026-12-01",
    });
    expect(await set.json()).toEqual({ key: "spotify ab", date: "2026-12-01" });
    expect(JSON.parse(kvGet("fdv2_abo_reminders")!)).toEqual({
      "spotify ab": "2026-12-01",
    });

    const cleared = await post("/reminder", { key: "spotify ab", date: null });
    expect(await cleared.json()).toEqual({ key: "spotify ab", date: null });
    expect(JSON.parse(kvGet("fdv2_abo_reminders")!)).toEqual({});
  });

  it.each([
    ["/ignore", {}, "key fehlt — bitte ein Abo auswählen"],
    ["/reminder", { date: "2026-12-01" }, "key fehlt — bitte ein Abo auswählen"],
    ["/ignore", { key: ["spotify ab"] }, "key fehlt — bitte ein Abo auswählen"],
    ["/reminder", { key: "spotify ab", date: "bald" }, "Datum muss das Format YYYY-MM-DD haben"],
    [
      "/recategorize",
      { key: "spotify ab" },
      "key und catId fehlen — bitte Abo und Kategorie auswählen",
    ],
  ])("rejects %s without its fields and writes nothing", async (url, body, error) => {
    const res = await post(url, body);

    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error });
    expect(kvGet("fdv2_abo_ignored")).toBeUndefined();
    expect(kvGet("fdv2_abo_reminders")).toBeUndefined();
  });
});
