// id: ADR-0013
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { MockInstance } from "vitest";
import fs from "fs";
import os from "os";
import path from "path";
import { inferCatSource } from "./catSource.ts";
import type { RecurringRule, Transaction, TxMeta } from "../../shared/kernel/types.ts";

/**
 * Categories written before `TxMeta.catSource` existed get one at startup
 * (ORGME-CAT-PROVENANCE), judged against the rules on disk: without it the
 * recategorise route could either never recompute them or overwrite the
 * owner's picks, which is the bug the field fixes.
 */

const RENT_RULE = {
  id: "rule_rent",
  defaultCat: "wohnen",
} as RecurringRule;

const CAT_RULES = [{ cat: "lebensmittel", kw: ["rewe"] }];

const tx = (txId: string, desc: string): Transaction => ({
  txId,
  date: "2026-08-03",
  desc,
  amountCents: -1_000,
});

describe("inferCatSource", () => {
  it("calls the keyword result automatic", () => {
    const meta = { txId: "a", catOverride: "lebensmittel" };
    expect(inferCatSource(tx("a", "REWE"), meta, CAT_RULES, [])).toBe("auto");
  });

  it("calls the bound rule's defaultCat the rule's, before the keyword result", () => {
    const meta = { txId: "a", catOverride: "wohnen", seriesId: "rule_rent" };
    const both = [{ cat: "wohnen", kw: ["hausverwaltung"] }];
    expect(inferCatSource(tx("a", "Hausverwaltung"), meta, both, [RENT_RULE])).toBe("rule");
  });

  it("calls anything else the owner's", () => {
    const meta = { txId: "a", catOverride: "sub" };
    expect(inferCatSource(tx("a", "Spotify"), meta, CAT_RULES, [])).toBe("manual");
  });

  it("does not credit a rule whose defaultCat is not the stored category", () => {
    const meta = { txId: "a", catOverride: "sub", seriesId: "rule_rent" };
    expect(inferCatSource(tx("a", "Hausverwaltung"), meta, CAT_RULES, [RENT_RULE])).toBe("manual");
  });
});

describe("labelCategorySources", () => {
  let root: string;
  let errorSpy: MockInstance<typeof console.error>;

  const write = (file: string, value: unknown) =>
    fs.writeFileSync(path.join(root, file), JSON.stringify(value));
  const read = (file: string) => fs.readFileSync(path.join(root, file), "utf8");

  async function label(): Promise<number> {
    vi.resetModules();
    const { setLedgerDataRoot } = await import("../core/ledgerDataRoot.ts");
    setLedgerDataRoot(root);
    const { labelCategorySources } = await import("./catSource.ts");
    return labelCategorySources();
  }

  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), "finance-catsource-"));
    errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    vi.spyOn(console, "log").mockImplementation(() => {});
    write("fdv2_cat_rules.json", CAT_RULES);
    write("fdv2_recurring_rules.json", [RENT_RULE]);
    write("tx_2026-08.json", [
      tx("t_rewe", "REWE Markt"),
      tx("t_rent", "Hausverwaltung"),
      tx("t_sub", "Spotify AB"),
      tx("t_done", "Spotify AB"),
      tx("t_notes", "Kiosk"),
    ]);
    write("meta_2026-08.json", [
      { txId: "t_rewe", catOverride: "lebensmittel" },
      { txId: "t_rent", catOverride: "wohnen", seriesId: "rule_rent" },
      { txId: "t_sub", catOverride: "sub" },
      { txId: "t_done", catOverride: "other", catSource: "manual" },
      { txId: "t_notes", notes: "no category" },
      { txId: "t_gone", catOverride: "sub" },
    ]);
  });

  afterEach(() => {
    fs.rmSync(root, { recursive: true, force: true });
    vi.restoreAllMocks();
  });

  it("labels each unlabelled category and leaves every other row as it was", async () => {
    expect(await label()).toBe(3);

    expect(JSON.parse(read("meta_2026-08.json"))).toEqual([
      { txId: "t_rewe", catOverride: "lebensmittel", catSource: "auto" },
      {
        txId: "t_rent",
        catOverride: "wohnen",
        seriesId: "rule_rent",
        catSource: "rule",
      },
      { txId: "t_sub", catOverride: "sub", catSource: "manual" },
      { txId: "t_done", catOverride: "other", catSource: "manual" },
      { txId: "t_notes", notes: "no category" },
      // Its transaction is gone, so there is nothing to judge it by.
      { txId: "t_gone", catOverride: "sub" },
    ] satisfies TxMeta[]);
  });

  it("only reads on the next start", async () => {
    await label();
    const once = read("meta_2026-08.json");
    const mtime = fs.statSync(path.join(root, "meta_2026-08.json")).mtimeMs;

    expect(await label()).toBe(0);
    expect(read("meta_2026-08.json")).toBe(once);
    expect(fs.statSync(path.join(root, "meta_2026-08.json")).mtimeMs).toBe(mtime);
  });

  it("skips a month it cannot read, logs it, and labels the others", async () => {
    fs.writeFileSync(path.join(root, "meta_2026-07.json"), '[{"txId": "x",]');
    write("tx_2026-07.json", [tx("x", "REWE")]);

    expect(await label()).toBe(3);
    expect(read("meta_2026-07.json")).toBe('[{"txId": "x",]');
    expect(String(errorSpy.mock.calls[0]?.[0])).toContain("2026-07");
  });

  it.each([
    ["unreadable", "fdv2_cat_rules.json", "[{"],
    ["not a list", "fdv2_recurring_rules.json", '{"id": "rule_rent"}'],
  ])(
    "labels nothing while a rule file is %s, so no owner's pick is called automatic",
    async (_what, file, content) => {
      fs.writeFileSync(path.join(root, file), content);
      const before = read("meta_2026-08.json");

      expect(await label()).toBe(0);
      expect(read("meta_2026-08.json")).toBe(before);
      expect(errorSpy).toHaveBeenCalled();
    },
  );
});
