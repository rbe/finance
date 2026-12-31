// id: ADR-0007
// id: ADR-0013
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Category, RecurringRule, Transaction, TxMeta } from "../shared/kernel/types.ts";

/**
 * The finance write tools of the assistant (W-23): they change the sidecar,
 * the KV documents and the entered depot prices, never a booking. Invented
 * data in a temp data root; no bank row file may change by one byte.
 */

const IBAN = "DE00123456780000000099";
const CATS: Category[] = [
  {
    id: "food",
    label: "Lebensmittel",
    icon: "F",
    budgetCents: 30_000,
    color: "#111111",
  },
  {
    id: "home",
    label: "Wohnen",
    icon: "H",
    budgetCents: 90_000,
    color: "#222222",
  },
  {
    id: "other",
    label: "Sonstiges",
    icon: "O",
    budgetCents: 0,
    color: "#333333",
  },
];
const TXS_MARCH: Transaction[] = [
  {
    txId: "tx_a_1",
    date: "2026-03-05",
    desc: "Markt Nord",
    amountCents: -4_550,
    counterpartyIban: IBAN,
    _remit: "REMIT-SECRET",
  } as Transaction,
  {
    txId: "tx_a_2",
    date: "2026-03-02",
    desc: "Hausverwaltung",
    amountCents: -80_000,
  } as Transaction,
];
const TXS_FEB: Transaction[] = [
  {
    txId: "tx_b_1",
    date: "2026-02-03",
    desc: "Hausverwaltung",
    amountCents: -80_000,
  } as Transaction,
  {
    txId: "tx_b_2",
    date: "2026-02-10",
    desc: "Markt Nord",
    amountCents: -3_000,
  } as Transaction,
];
const RULE: RecurringRule = {
  id: "rule_rent",
  label: "Miete",
  direction: "expense",
  defaultCat: "home",
  match: {
    counterpartyIban: IBAN,
    descKey: "hausverwaltung",
    expectedAmountCents: -80_000,
    amountTolerancePct: 5,
    dateTolerance: 5,
  },
  schedule: { kind: "monthly", dayOfMonth: 1 },
  active: true,
  startMonth: "2026-02",
  logicalMonthPolicy: "scheduledMonth",
  deduplicateStats: true,
  projectFuture: false,
};

let root = "";
let finance = "";

const bytesOfBankRows = () =>
  Object.fromEntries(
    fs
      .readdirSync(finance)
      .filter((f) => /^tx_.*\.json$/.test(f))
      .map((f) => [f, fs.readFileSync(path.join(finance, f), "utf8")]),
  );

async function tools() {
  const { FINANCE_TOOLS } = await import("../server/assistant/financeTools.ts");
  return new Map(FINANCE_TOOLS.map((t) => [t.name, t]));
}

async function call(name: string, args: unknown): Promise<Record<string, unknown>> {
  const tool = (await tools()).get(name)!;
  return JSON.parse(JSON.stringify(tool.invoke(args)));
}

async function refOf(txId: string) {
  const { bookingRef } = await import("../server/ledger/bookingRef.ts");
  return bookingRef(txId);
}

const metaOf = (month: string, txId: string): TxMeta | undefined =>
  (JSON.parse(fs.readFileSync(path.join(finance, `meta_${month}.json`), "utf8")) as TxMeta[]).find(
    (m) => m.txId === txId,
  );

beforeEach(async () => {
  vi.resetModules();
  root = fs.mkdtempSync(path.join(os.tmpdir(), "finance-write-tools-"));
  finance = path.join(root, "finance");
  fs.mkdirSync(finance, { recursive: true });
  const { setLedgerDataRoot } = await import("../server/core/ledgerDataRoot.ts");
  setLedgerDataRoot(finance);
  const { kvSet } = await import("../server/core/kv.ts");
  kvSet("fdv2_cats", JSON.stringify(CATS));
  kvSet(
    "fdv2_cat_rules",
    JSON.stringify([
      { cat: "food", kw: ["markt"] },
      { cat: "home", kw: [] },
    ]),
  );
  kvSet("fdv2_recurring_rules", JSON.stringify([RULE]));
  fs.writeFileSync(path.join(finance, "tx_2026-03.json"), JSON.stringify(TXS_MARCH));
  fs.writeFileSync(path.join(finance, "tx_2026-02.json"), JSON.stringify(TXS_FEB));
  fs.writeFileSync(
    path.join(finance, "meta_2026-03.json"),
    JSON.stringify([
      { txId: "tx_a_1", catOverride: "food", catSource: "auto" },
      {
        txId: "tx_a_2",
        catOverride: "home",
        catSource: "rule",
        seriesId: "rule_rent",
      },
    ]),
  );
  fs.writeFileSync(
    path.join(finance, "meta_2026-02.json"),
    JSON.stringify([
      {
        txId: "tx_b_1",
        catOverride: "home",
        catSource: "rule",
        seriesId: "rule_rent",
      },
    ]),
  );
});

afterEach(() => {
  fs.rmSync(root, { recursive: true, force: true });
});

describe("booking reference", () => {
  it("is a 12-hex prefix that is not the txId, and the read output keeps its privacy", async () => {
    const ref = await refOf("tx_a_1");
    expect(ref).toMatch(/^[0-9a-f]{12}$/);
    expect(ref).not.toContain("tx_a_1");
    const out = JSON.stringify(await call("list_transactions", { month: "2026-03" }));
    expect(out).toContain(ref);
    for (const secret of ["tx_a_1", IBAN, "REMIT-SECRET", "txId"])
      expect(out).not.toContain(secret);
  });

  it("returns an error for an unknown reference and never throws", async () => {
    const r = await call("set_booking_note", {
      month: "2026-03",
      ref: "0123456789ab",
      note: "x",
    });
    expect(r.error).toEqual(expect.stringContaining("No booking"));
  });

  it("finds a booking in the month next to the one given (logical month)", async () => {
    const r = await call("set_booking_note", {
      month: "2026-04",
      ref: await refOf("tx_a_2"),
      note: "April",
    });
    expect(r.error).toBeUndefined();
    expect(metaOf("2026-03", "tx_a_2")?.notes).toBe("April");
  });
});

describe("booking sidecar tools", () => {
  it("sets the category as the owner's pick, by id or by name", async () => {
    const ref = await refOf("tx_a_1");
    const r = await call("set_booking_category", {
      month: "2026-03",
      ref,
      category: "wohnen",
    });
    expect(r.category).toBe("home");
    expect(metaOf("2026-03", "tx_a_1")).toMatchObject({
      catOverride: "home",
      catSource: "manual",
    });
    expect(
      (
        await call("set_booking_category", {
          month: "2026-03",
          ref,
          category: "nope",
        })
      ).error,
    ).toBeDefined();
  });

  it("sets and clears a note and bounds its length", async () => {
    const ref = await refOf("tx_a_1");
    await call("set_booking_note", {
      month: "2026-03",
      ref,
      note: "  Wocheneinkauf ",
    });
    expect(metaOf("2026-03", "tx_a_1")?.notes).toBe("Wocheneinkauf");
    await call("set_booking_note", { month: "2026-03", ref, note: "" });
    expect(metaOf("2026-03", "tx_a_1")?.notes).toBeUndefined();
    expect(
      (
        await call("set_booking_note", {
          month: "2026-03",
          ref,
          note: "x".repeat(501),
        })
      ).error,
    ).toBeDefined();
  });

  it("hides and shows a booking, and refuses a rule's deduplicated hide", async () => {
    const ref = await refOf("tx_a_1");
    await call("set_booking_hidden", { month: "2026-03", ref, hidden: true });
    expect(metaOf("2026-03", "tx_a_1")).toMatchObject({
      hiddenFromStats: true,
      hiddenReason: "manual",
    });
    await call("set_booking_hidden", { month: "2026-03", ref, hidden: false });
    expect(metaOf("2026-03", "tx_a_1")?.hiddenFromStats).toBeUndefined();
    expect(metaOf("2026-03", "tx_a_1")?.hiddenReason).toBeUndefined();

    fs.writeFileSync(
      path.join(finance, "meta_2026-03.json"),
      JSON.stringify([{ txId: "tx_a_1", hiddenFromStats: true, hiddenReason: "deduplicated" }]),
    );
    const r = await call("set_booking_hidden", {
      month: "2026-03",
      ref,
      hidden: false,
    });
    expect(r.error).toEqual(expect.stringContaining("recurring rule"));
  });
});

describe("category and keyword tools", () => {
  const cats = async () =>
    JSON.parse((await import("../server/core/kv.ts")).kvGet("fdv2_cats")!) as Category[];
  const rules = async () =>
    JSON.parse((await import("../server/core/kv.ts")).kvGet("fdv2_cat_rules")!) as {
      cat: string;
      kw: string[];
    }[];

  it("creates a category with cents, an id like the UI's, an empty keyword row, and refuses a duplicate label", async () => {
    const r = (await call("create_category", {
      label: "Reisen",
      budget: 120.5,
      color: "#abcdef",
    })) as { category: Category };
    expect(r.category.budgetCents).toBe(12_050);
    expect(r.category.id).toMatch(/^cat_\d+$/);
    expect((await rules()).some((x) => x.cat === r.category.id && x.kw.length === 0)).toBe(true);
    expect((await call("create_category", { label: "reisen" })).error).toBeDefined();
    expect((await call("create_category", { label: "Neu", budget: 1.234 })).error).toBeDefined();
  });

  it("updates only the given fields, and a neutral category has no budget", async () => {
    await call("update_category", {
      category: "Lebensmittel",
      label: "Essen",
      budget: 250,
    });
    const food = (await cats()).find((c) => c.id === "food")!;
    expect(food).toMatchObject({
      label: "Essen",
      budgetCents: 25_000,
      color: "#111111",
    });
    await call("update_category", { category: "food", neutral: true });
    expect((await cats()).find((c) => c.id === "food")).toMatchObject({
      budgetCents: 0,
      neutral: true,
    });
    expect(
      (await call("update_category", { category: "home", label: "essen" })).error,
    ).toBeDefined();
  });

  it("refuses to delete a category while bookings, keywords or rules use it, then deletes", async () => {
    const used = await call("delete_category", { category: "home" });
    expect(used.error).toEqual(expect.stringContaining("2 bookings"));
    expect(used.error).toEqual(expect.stringContaining("1 recurring rules"));
    expect((await call("delete_category", { category: "food" })).error).toEqual(
      expect.stringContaining("1 keywords"),
    );
    expect((await call("delete_category", { category: "other" })).error).toBeDefined();
    const created = (await call("create_category", { label: "Leer" })) as {
      category: Category;
    };
    expect((await call("delete_category", { category: "Leer" })).deleted).toBeDefined();
    expect((await cats()).some((c) => c.id === created.category.id)).toBe(false);
    expect((await rules()).some((x) => x.cat === created.category.id)).toBe(false);
  });

  it("adds, changes and deletes keywords without recategorizing", async () => {
    const before = fs.readFileSync(path.join(finance, "meta_2026-03.json"), "utf8");
    expect(
      (
        await call("add_keyword_rule", {
          category: "home",
          keyword: " Hausverwaltung ",
        })
      ).keywords,
    ).toEqual(["Hausverwaltung"]);
    expect(
      (
        await call("add_keyword_rule", {
          category: "home",
          keyword: "hausverwaltung",
        })
      ).error,
    ).toBeDefined();
    expect(
      (
        await call("update_keyword_rule", {
          category: "home",
          keyword: "hausverwaltung",
          newKeyword: "Miete",
        })
      ).keywords,
    ).toEqual(["Miete"]);
    expect(
      (
        await call("delete_keyword_rule", {
          category: "home",
          keyword: "Miete",
        })
      ).keywords,
    ).toEqual([]);
    expect(
      (
        await call("delete_keyword_rule", {
          category: "home",
          keyword: "Miete",
        })
      ).error,
    ).toBeDefined();
    expect(fs.readFileSync(path.join(finance, "meta_2026-03.json"), "utf8")).toBe(before);
  });

  it("recategorizes by the keyword rules and keeps the owner's picks", async () => {
    await call("add_keyword_rule", { category: "home", keyword: "markt" });
    await call("set_booking_category", {
      month: "2026-02",
      ref: await refOf("tx_b_2"),
      category: "other",
    });
    const r = await call("recategorize_bookings", {});
    expect(r.kept).toBeGreaterThanOrEqual(1);
    expect(metaOf("2026-02", "tx_b_2")?.catOverride).toBe("other");
    expect(metaOf("2026-03", "tx_a_1")?.catOverride).toBe("food");
  });
});

describe("Abo and recurring rule tools", () => {
  const kv = async (key: string) =>
    JSON.parse((await import("../server/core/kv.ts")).kvGet(key) ?? "null") as unknown;

  it("lists the Abo key and sets ignored and the reminder explicitly", async () => {
    const list = (await call("list_recurring", {})) as {
      items: { key: string }[];
      unconfirmed: { key: string }[];
    };
    expect([...list.items, ...list.unconfirmed].every((i) => typeof i.key === "string")).toBe(true);
    await call("set_abo_ignored", { abo: "hausverwaltung", ignored: true });
    await call("set_abo_ignored", { abo: "hausverwaltung", ignored: true });
    expect(await kv("fdv2_abo_ignored")).toEqual(["hausverwaltung"]);
    await call("set_abo_ignored", { abo: "hausverwaltung", ignored: false });
    expect(await kv("fdv2_abo_ignored")).toEqual([]);
    await call("set_abo_reminder", {
      abo: "hausverwaltung",
      date: "2026-12-01",
    });
    expect(await kv("fdv2_abo_reminders")).toEqual({
      hausverwaltung: "2026-12-01",
    });
    await call("set_abo_reminder", { abo: "hausverwaltung", date: null });
    expect(await kv("fdv2_abo_reminders")).toEqual({});
    expect((await call("set_abo_reminder", { abo: "x", date: "1.12.2026" })).error).toBeDefined();
  });

  it("sets the category of every booking of one Abo", async () => {
    const r = await call("set_abo_category", {
      abo: "hausverwaltung",
      category: "other",
    });
    expect(r.updated).toBe(2);
    expect(metaOf("2026-02", "tx_b_1")).toMatchObject({
      catOverride: "other",
      catSource: "manual",
    });
  });

  it("lists, updates and deletes a recurring rule, and shows no IBAN", async () => {
    const listed = JSON.stringify(await call("list_recurring_rules", {}));
    expect(listed).toContain("rule_rent");
    expect(listed).not.toContain(IBAN);
    await call("update_recurring_rule", {
      id: "rule_rent",
      category: "Sonstiges",
    });
    expect(metaOf("2026-03", "tx_a_2")?.catOverride).toBe("other");
    const upd = (await call("update_recurring_rule", {
      id: "rule_rent",
      category: "Sonstiges",
      expectedAmount: -81.5,
      endMonth: "2026-12",
    })) as { rule: { category: string; endMonth: string } };
    expect(upd.rule).toMatchObject({
      category: "Sonstiges",
      endMonth: "2026-12",
    });
    expect(
      ((await kv("fdv2_recurring_rules")) as RecurringRule[])[0].match.expectedAmountCents,
    ).toBe(-8_150);
    await call("update_recurring_rule", { id: "rule_rent", endMonth: null });
    expect(((await kv("fdv2_recurring_rules")) as RecurringRule[])[0].endMonth).toBeUndefined();
    expect((await call("update_recurring_rule", { id: "rule_rent" })).error).toBeDefined();
    expect(
      (await call("update_recurring_rule", { id: "nope", active: false })).error,
    ).toBeDefined();
    expect((await call("delete_recurring_rule", { id: "rule_rent" })).deleted).toBe("rule_rent");
    expect(metaOf("2026-03", "tx_a_2")?.seriesId).toBeUndefined();
    expect((await call("delete_recurring_rule", { id: "rule_rent" })).error).toBeDefined();
  });

  it("creates a rule from a detected Abo, and says so when it is not detected", async () => {
    fs.writeFileSync(
      path.join(finance, "tx_2026-04.json"),
      JSON.stringify([
        {
          txId: "tx_c_1",
          date: "2026-04-03",
          desc: "Hausverwaltung",
          amountCents: -80_000,
        },
      ]),
    );
    await call("delete_recurring_rule", { id: "rule_rent" });
    const r = (await call("create_recurring_rule_from_abo", {
      abo: "hausverwaltung",
    })) as { rule?: { id: string }; error?: string };
    expect(r.rule?.id).toMatch(/^rule_/);
    expect((await kv("fdv2_recurring_rules")) as RecurringRule[]).toHaveLength(1);
    expect(
      (await call("create_recurring_rule_from_abo", { abo: "gibt-es-nicht" })).error,
    ).toBeDefined();
  });
});

describe("depot price tools", () => {
  const ISIN = "DE000TEST0A1";
  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(2026, 10, 25, 12, 0, 0));
    const { kvSet } = await import("../server/core/kv.ts");
    kvSet(
      "fdv2_depot_positions",
      JSON.stringify({
        asOf: "2026-11-20",
        positions: [
          {
            isin: ISIN,
            name: "MUSTER AG",
            wkn: "",
            kind: "AKTIE",
            qtyMicro: 10_000_000,
            costCents: 25_000,
            priceE4: 275_000,
            priceDate: "2026-11-20",
          },
        ],
      }),
    );
  });
  afterEach(() => vi.useRealTimers());

  it("enters and removes a price with the route's validation", async () => {
    const ok = await call("set_depot_price", {
      isin: ISIN,
      price: 30.5,
      date: "2026-11-24",
    });
    expect(ok.error).toBeUndefined();
    const { readDepotPrices } = await import("../server/ledger/depotStore.ts");
    expect(readDepotPrices()[ISIN]).toEqual({
      priceE4: 305_000,
      date: "2026-11-24",
    });
    expect(
      (
        await call("set_depot_price", {
          isin: ISIN,
          price: 30,
          date: "2026-11-26",
        })
      ).error,
    ).toBeDefined();
    expect(
      (
        await call("set_depot_price", {
          isin: ISIN,
          price: 30,
          date: "2026-11-19",
        })
      ).error,
    ).toBeDefined();
    expect(
      (
        await call("set_depot_price", {
          isin: "DE000TEST0B9",
          price: 30,
          date: "2026-11-24",
        })
      ).error,
    ).toBeDefined();
    expect(
      (await call("set_depot_price", { isin: ISIN, price: 0, date: "2026-11-24" })).error,
    ).toBeDefined();
    expect(
      (
        await call("set_depot_price", {
          isin: ISIN,
          price: 1.23456,
          date: "2026-11-24",
        })
      ).error,
    ).toBeDefined();
    expect((await call("delete_depot_price", { isin: ISIN })).deleted).toBe(ISIN);
    expect(readDepotPrices()[ISIN]).toBeUndefined();
    expect((await call("delete_depot_price", { isin: ISIN })).error).toBeDefined();
  });
});

describe("the boundary of the write tools", () => {
  it("writes no bank row file by a single byte", async () => {
    const before = bytesOfBankRows();
    const ref = await refOf("tx_a_1");
    const m = { month: "2026-03", ref };
    await call("set_booking_category", { ...m, category: "home" });
    await call("set_booking_note", { ...m, note: "n" });
    await call("set_booking_hidden", { ...m, hidden: true });
    await call("set_booking_hidden", { ...m, hidden: false });
    const created = (await call("create_category", { label: "Neu" })) as {
      category: Category;
    };
    await call("update_category", { category: created.category.id, budget: 5 });
    await call("add_keyword_rule", { category: "Neu", keyword: "abc" });
    await call("update_keyword_rule", {
      category: "Neu",
      keyword: "abc",
      newKeyword: "abd",
    });
    await call("delete_keyword_rule", { category: "Neu", keyword: "abd" });
    await call("delete_category", { category: "Neu" });
    await call("recategorize_bookings", {});
    await call("set_abo_ignored", { abo: "hausverwaltung", ignored: true });
    await call("set_abo_reminder", {
      abo: "hausverwaltung",
      date: "2026-12-01",
    });
    await call("set_abo_category", {
      abo: "hausverwaltung",
      category: "other",
    });
    await call("update_recurring_rule", { id: "rule_rent", active: false });
    await call("delete_recurring_rule", { id: "rule_rent" });
    await call("create_recurring_rule_from_abo", { abo: "hausverwaltung" });
    expect(bytesOfBankRows()).toEqual(before);
  });

  it("offers exactly these tools that change data, and none for a booking itself", async () => {
    const changing = [...(await tools()).values()].filter((t) => t.kind !== "read");
    expect(changing.map((t) => t.name)).toEqual([
      "set_booking_category",
      "set_booking_note",
      "set_booking_hidden",
      "create_category",
      "update_category",
      "delete_category",
      "add_keyword_rule",
      "update_keyword_rule",
      "delete_keyword_rule",
      "recategorize_bookings",
      "set_abo_ignored",
      "set_abo_reminder",
      "set_abo_category",
      "create_recurring_rule_from_abo",
      "update_recurring_rule",
      "delete_recurring_rule",
      "set_depot_price",
      "delete_depot_price",
    ]);
  });
});
