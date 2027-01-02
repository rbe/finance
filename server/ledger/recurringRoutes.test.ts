// id: ADR-0014
// id: ADR-0013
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
 * The recurring routes that write categories record who set them
 * (ORGME-CAT-PROVENANCE): an Abo's bulk change is the owner's pick, and a
 * Dauerauftrag bound to an uncategorised row gives it the rule's category.
 * Neither may be undone by the next keyword edit.
 */
async function startServer(root: string) {
  vi.resetModules();
  const { setLedgerDataRoot } = await import("../core/ledgerDataRoot.ts");
  setLedgerDataRoot(root);
  fs.mkdirSync(root, { recursive: true });

  const { recurringRouter } = await import("./recurringRoutes.ts");
  const { apiErrorHandler } = await import("../core/errorHandler.ts");
  const app = express();
  app.use(express.json());
  app.use("/api/recurring", recurringRouter);
  app.use(apiErrorHandler);

  const server: Server = await new Promise((resolve) => {
    const s = app.listen(0, "127.0.0.1", () => resolve(s));
  });
  const { port } = server.address() as AddressInfo;
  return { server, baseUrl: `http://127.0.0.1:${port}` };
}

const MONTH = "2026-08";

const TXS: Transaction[] = [
  { txId: "s1", date: "2026-08-02", desc: "Spotify AB", amountCents: -1_099 },
  { txId: "s2", date: "2026-08-16", desc: "Spotify AB", amountCents: -1_099 },
  {
    txId: "k1",
    date: "2026-08-15",
    desc: "Beitrag Verein",
    amountCents: -12_300,
  },
  { txId: "r1", date: "2026-08-04", desc: "REWE Markt", amountCents: -2_350 },
];

describe("recurring routes record who set the category", () => {
  let tmpDir: string;
  let server: Server;
  let baseUrl: string;

  const readMeta = () =>
    new Map(
      (
        JSON.parse(fs.readFileSync(path.join(tmpDir, `meta_${MONTH}.json`), "utf8")) as TxMeta[]
      ).map((m) => [m.txId, m]),
    );

  const post = (url: string, body: unknown) =>
    fetch(`${baseUrl}/api/recurring${url}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });

  beforeEach(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "finance-recurring-src-"));
    ({ server, baseUrl } = await startServer(tmpDir));
    fs.writeFileSync(path.join(tmpDir, `tx_${MONTH}.json`), JSON.stringify(TXS));
    fs.writeFileSync(
      path.join(tmpDir, `meta_${MONTH}.json`),
      JSON.stringify([
        { txId: "s1", catOverride: "other", catSource: "auto" },
        { txId: "s2", catOverride: "sub", catSource: "auto" },
        { txId: "r1", catOverride: "lebensmittel", catSource: "auto" },
      ] satisfies TxMeta[]),
    );
  });

  afterEach(async () => {
    await new Promise<void>((r) => server.close(() => r()));
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it("files an Abo's bulk change as the owner's pick, also where the category already matched", async () => {
    const res = await post("/recategorize", {
      key: "spotify ab",
      catId: "sub",
    });

    expect(res.status).toBe(200);
    // Only s1's category changed; s2 already was `sub`.
    expect(await res.json()).toEqual({ updated: 1 });
    const meta = readMeta();
    expect(meta.get("s1")).toEqual({
      txId: "s1",
      catOverride: "sub",
      catSource: "manual",
    });
    expect(meta.get("s2")).toEqual({
      txId: "s2",
      catOverride: "sub",
      catSource: "manual",
    });
    expect(meta.get("r1")?.catSource).toBe("auto");
  });

  it("gives an uncategorised row the Dauerauftrag's category, and keeps an existing one", async () => {
    const res = await post("/rules", {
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
    });

    expect(res.status).toBe(200);
    expect(readMeta().get("k1")).toMatchObject({
      catOverride: "family",
      catSource: "rule",
    });
    expect(readMeta().get("r1")).toEqual({
      txId: "r1",
      catOverride: "lebensmittel",
      catSource: "auto",
    });
  });
});

describe("a Dauerauftrag's default category reaches its rows (ORGME-RULE-DEFAULTCAT)", () => {
  let tmpDir: string;
  let server: Server;
  let baseUrl: string;

  const BEITRAG = (txId: string, day: number): Transaction => ({
    txId,
    date: `${MONTH}-${String(day).padStart(2, "0")}`,
    desc: "Beitrag Verein",
    amountCents: -12_300,
  });

  const readMeta = () =>
    new Map(
      (
        JSON.parse(fs.readFileSync(path.join(tmpDir, `meta_${MONTH}.json`), "utf8")) as TxMeta[]
      ).map((m) => [m.txId, m]),
    );

  const send = (method: string, url: string, body: unknown) =>
    fetch(`${baseUrl}/api/recurring${url}`, {
      method,
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });

  beforeEach(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "finance-recurring-cat-"));
    ({ server, baseUrl } = await startServer(tmpDir));
    fs.writeFileSync(
      path.join(tmpDir, `tx_${MONTH}.json`),
      JSON.stringify([BEITRAG("plain", 15), BEITRAG("handpicked", 14), BEITRAG("keyword", 16)]),
    );
    fs.writeFileSync(
      path.join(tmpDir, `meta_${MONTH}.json`),
      JSON.stringify([
        { txId: "handpicked", catOverride: "kinder", catSource: "manual" },
        { txId: "keyword", catOverride: "other", catSource: "auto" },
      ] satisfies TxMeta[]),
    );
  });

  afterEach(async () => {
    await new Promise<void>((r) => server.close(() => r()));
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it("recategorises automatic and rule categories when defaultCat changes, and keeps manual ones", async () => {
    const created = await send("POST", "/rules", {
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
      deduplicateStats: false,
      projectFuture: false,
    });
    expect(created.status).toBe(200);
    const { id } = (await created.json()) as { id: string };

    // The rule beats the keyword result, as at import (ADR-0013 decision 9).
    expect(readMeta().get("keyword")).toMatchObject({
      catOverride: "family",
      catSource: "rule",
    });

    const patched = await send("PATCH", `/rules/${id}`, {
      defaultCat: "beitrag",
    });
    expect(patched.status).toBe(200);

    const meta = readMeta();
    // Before the fix both kept "family": rematchAllMonths kept any existing
    // category, so a changed defaultCat never reached the rows bound to it.
    expect(meta.get("plain")).toMatchObject({
      seriesId: id,
      catOverride: "beitrag",
      catSource: "rule",
    });
    expect(meta.get("keyword")).toMatchObject({
      catOverride: "beitrag",
      catSource: "rule",
    });
    expect(meta.get("handpicked")).toMatchObject({
      seriesId: id,
      catOverride: "kinder",
      catSource: "manual",
    });
  });
});

describe("a booking that a rule releases gets the category of the keywords", () => {
  let tmpDir: string;
  let server: Server;
  let baseUrl: string;
  let ruleId: string;

  const booking = (txId: string, day: string): Transaction => ({
    txId,
    date: `${MONTH}-${day}`,
    desc: "Beitrag Verein",
    amountCents: -12_300,
  });

  const readMeta = () =>
    new Map(
      (
        JSON.parse(fs.readFileSync(path.join(tmpDir, `meta_${MONTH}.json`), "utf8")) as TxMeta[]
      ).map((m) => [m.txId, m]),
    );

  const send = (method: string, url: string, body?: unknown) =>
    fetch(`${baseUrl}/api/recurring${url}`, {
      method,
      headers: { "content-type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });

  const createRule = async (defaultCat: string, dayOfMonth = 15) => {
    const created = await send("POST", "/rules", {
      label: "Beitrag",
      direction: "expense",
      defaultCat,
      match: {
        descKey: "beitrag verein",
        expectedAmountCents: -12_300,
        amountTolerancePct: 5,
        dateTolerance: 5,
      },
      schedule: { kind: "monthly", dayOfMonth },
      active: true,
      startMonth: "2026-01",
      logicalMonthPolicy: "calendar",
      deduplicateStats: true,
      projectFuture: false,
    });
    return ((await created.json()) as { id: string }).id;
  };

  const expectReleased = () => {
    const meta = readMeta();
    expect(meta.get("bound")).toEqual({ txId: "bound", catOverride: "verein", catSource: "auto" });
    expect(meta.get("handpicked")).toEqual({
      txId: "handpicked",
      catOverride: "kinder",
      catSource: "manual",
    });
  };

  beforeEach(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "finance-recurring-release-"));
    ({ server, baseUrl } = await startServer(tmpDir));
    const { kvSet } = await import("../core/kv.ts");
    kvSet("fdv2_cat_rules", JSON.stringify([{ cat: "verein", kw: ["verein"] }]));
    fs.writeFileSync(
      path.join(tmpDir, `tx_${MONTH}.json`),
      JSON.stringify([booking("bound", "15"), booking("handpicked", "14")]),
    );
    fs.writeFileSync(
      path.join(tmpDir, `meta_${MONTH}.json`),
      JSON.stringify([
        { txId: "handpicked", catOverride: "kinder", catSource: "manual" },
      ] satisfies TxMeta[]),
    );
    ruleId = await createRule("family");
    expect(readMeta().get("bound")).toMatchObject({ seriesId: ruleId, catOverride: "family" });
  });

  afterEach(async () => {
    await new Promise<void>((r) => server.close(() => r()));
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it("when the amount of the rule changes", async () => {
    await send("PATCH", `/rules/${ruleId}`, { match: { expectedAmountCents: -50_000 } });
    expectReleased();
  });

  it("when the rule is turned off", async () => {
    await send("PATCH", `/rules/${ruleId}`, { active: false });
    expectReleased();
  });

  it("when the rule is deleted", async () => {
    expect((await send("DELETE", `/rules/${ruleId}`)).status).toBe(204);
    expectReleased();
  });

  it("when the rule ends before the month of the booking", async () => {
    await send("PATCH", `/rules/${ruleId}`, { endMonth: MONTH });
    expect(readMeta().get("bound")).toMatchObject({ seriesId: ruleId, catOverride: "family" });

    await send("PATCH", `/rules/${ruleId}`, { endMonth: "2026-07" });
    expectReleased();
  });

  it.each(["DELETE", "PATCH"])("unless another rule matches it after a %s", async (method) => {
    const other = await createRule("freizeit", 13);
    expect(readMeta().get("bound")?.seriesId).toBe(ruleId);

    await send(method, `/rules/${ruleId}`, method === "PATCH" ? { active: false } : undefined);

    expect(readMeta().get("bound")).toMatchObject({
      seriesId: other,
      catOverride: "freizeit",
      catSource: "rule",
    });
  });

  it("but keeps a category of unknown origin", async () => {
    const unknown: TxMeta = { txId: "bound", catOverride: "alt", seriesId: ruleId };
    fs.writeFileSync(path.join(tmpDir, `meta_${MONTH}.json`), JSON.stringify([unknown]));

    await send("DELETE", `/rules/${ruleId}`);

    expect(readMeta().get("bound")).toEqual({ txId: "bound", catOverride: "alt" });
  });

  it.each(["DELETE", "PATCH"])("and a %s changes nothing without the keywords", async (method) => {
    const { kvGet, kvSet } = await import("../core/kv.ts");
    kvSet("fdv2_cat_rules", JSON.stringify({ broken: true }));
    const rules = kvGet("fdv2_recurring_rules");

    const res = await send(method, `/rules/${ruleId}`, method === "PATCH" ? { active: false } : {});

    expect(res.status).toBe(500);
    expect(kvGet("fdv2_recurring_rules")).toBe(rules);
    expect(readMeta().get("bound")?.seriesId).toBe(ruleId);
  });

  it("also when an earlier version released it and kept the category of the rule", async () => {
    await send("PATCH", `/rules/${ruleId}`, { active: false });
    const leftOver: TxMeta = { txId: "bound", catOverride: "family", catSource: "rule" };
    fs.writeFileSync(
      path.join(tmpDir, `meta_${MONTH}.json`),
      JSON.stringify([leftOver, readMeta().get("handpicked")]),
    );
    await send("POST", `/rules/${ruleId}/rematch`);
    expectReleased();
  });
});

describe("a recurring income becomes a rule from detection (ORGME-SALARY-RULES)", () => {
  let tmpDir: string;
  let server: Server;
  let baseUrl: string;

  const salary = (txId: string, date: string): Transaction => ({
    txId,
    date,
    desc: "Arbeitgeber GmbH",
    amountCents: 250_000,
  });

  beforeEach(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "finance-recurring-income-"));
    ({ server, baseUrl } = await startServer(tmpDir));
    const months: [string, string][] = [
      ["2026-01", "2026-01-28"],
      ["2026-02", "2026-02-27"],
      ["2026-03", "2026-03-27"],
    ];
    for (const [month, date] of months) {
      fs.writeFileSync(
        path.join(tmpDir, `tx_${month}.json`),
        JSON.stringify([salary(`sal-${month}`, date)]),
      );
    }
  });

  afterEach(async () => {
    await new Promise<void>((r) => server.close(() => r()));
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it("creates an income rule and binds the salary rows to it", async () => {
    // Before the fix detection saw expenses only, so this answered 404.
    const res = await fetch(`${baseUrl}/api/recurring/rules/from-detection`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ key: "arbeitgeber gmbh", direction: "income" }),
    });
    expect(res.status).toBe(200);
    const rule = (await res.json()) as { id: string; direction: string };
    expect(rule.direction).toBe("income");

    const meta = JSON.parse(
      fs.readFileSync(path.join(tmpDir, "meta_2026-03.json"), "utf8"),
    ) as TxMeta[];
    expect(meta.find((m) => m.txId === "sal-2026-03")?.seriesId).toBe(rule.id);
  });

  it("still looks among expenses when no direction is sent", async () => {
    const res = await fetch(`${baseUrl}/api/recurring/rules/from-detection`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ key: "arbeitgeber gmbh" }),
    });
    expect(res.status).toBe(404);
  });
});

describe("rent paid in two parts a month (ORGME-ABO-INTERVAL)", () => {
  let tmpDir: string;
  let server: Server;
  let baseUrl: string;

  // Invented: rent of 1 000 € a month, paid as 600 € on the 1st and 400 € on the 3rd.
  const rentParts = (month: string): Transaction[] => [
    {
      txId: `ma-${month}`,
      date: `${month}-01`,
      desc: "Miete Wohnung",
      amountCents: -60_000,
    },
    {
      txId: `mb-${month}`,
      date: `${month}-03`,
      desc: "Miete Wohnung",
      amountCents: -40_000,
    },
  ];
  const MONTHS = ["2026-01", "2026-02", "2026-03"];

  beforeEach(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "finance-recurring-rent-"));
    ({ server, baseUrl } = await startServer(tmpDir));
    for (const month of MONTHS) {
      fs.writeFileSync(path.join(tmpDir, `tx_${month}.json`), JSON.stringify(rentParts(month)));
    }
  });

  afterEach(async () => {
    await new Promise<void>((r) => server.close(() => r()));
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it("reports the rent as monthly with 1 000 € a month in the Abo totals", async () => {
    const { recurringStats } = await import("./statsQueries.ts");
    const stats = recurringStats(null);
    const rent = stats.items.find((i) => i.key === "miete wohnung");
    expect(rent?.freq).toBe("monthly");
    expect(rent?.periodCents).toBe(-100_000);
    expect(stats.totalMonthlyCents).toBe(-100_000);
    expect(stats.totalYearlyCents).toBe(-1_200_000);
  });

  it("builds a monthly rule that keeps both parts in the stats", async () => {
    const res = await fetch(`${baseUrl}/api/recurring/rules/from-detection`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ key: "miete wohnung" }),
    });
    expect(res.status).toBe(200);
    const rule = (await res.json()) as RecurringRule;
    expect(rule.schedule.kind).toBe("monthly");
    expect(rule.deduplicateStats).toBe(false);
  });

  it("binds both unequal rent parts of every month to a rule from detection", async () => {
    const res = await fetch(`${baseUrl}/api/recurring/rules/from-detection`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ key: "miete wohnung" }),
    });
    expect(res.status).toBe(200);
    // Before ORGME-RENT-PARTS the rule expected the mean booking (500 €)
    // with 5 % tolerance, so neither the 600 € nor the 400 € part matched it.
    for (const month of MONTHS) {
      const metas = JSON.parse(
        fs.readFileSync(path.join(tmpDir, `meta_${month}.json`), "utf8"),
      ) as TxMeta[];
      const bound = metas.filter((m) => m.seriesId).map((m) => m.txId);
      expect(bound.sort()).toEqual([`ma-${month}`, `mb-${month}`]);
    }
  });

  it("builds one rule for the monthly sum of the parts", async () => {
    const res = await fetch(`${baseUrl}/api/recurring/rules/from-detection`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ key: "miete wohnung" }),
    });
    const rule = (await res.json()) as RecurringRule;
    expect(rule.match.expectedAmountCents).toBe(-100_000);
    expect(rule.match.amountIsPeriodSum).toBe(true);
    // The parts are 2 days apart: 5 days of drift plus 2.
    expect(rule.match.dateTolerance).toBe(7);
  });
});
