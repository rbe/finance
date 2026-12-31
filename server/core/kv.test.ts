// id: ADR-0002
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import fs from "fs";
import os from "os";
import path from "path";

/**
 * `core/kv.ts` and `core/ledgerDataRoot.ts` hold module-scoped mutable state
 * (`db`, `financeKvInitialized`, `ledgerDataRoot`). Each test needs a fresh
 * module instance pointed at its own temp dir, so we `vi.resetModules()` and
 * re-import both modules together before every test.
 */
async function freshKv(root: string) {
  vi.resetModules();
  const { setLedgerDataRoot } = await import("./ledgerDataRoot.ts");
  setLedgerDataRoot(root);
  return import("./kv.ts");
}

describe("core/kv key validation", () => {
  let tmpDir: string;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "finance-kv-test-"));
  });

  it("accepts legitimate fdv2_* keys in use across the codebase", async () => {
    const { isValidKvKey } = await freshKv(tmpDir);
    const financeKeys = [
      "fdv2_cats",
      "fdv2_cat_rules",
      "fdv2_recurring_rules",
      "fdv2_abo_ignored",
      "fdv2_abo_reminders",
      "fdv2_tx",
    ];
    for (const key of financeKeys) {
      expect(isValidKvKey(key)).toBe(true);
    }
  });

  it("keeps a key named like a member of every object apart from the other keys", async () => {
    const { kvGet, kvSet } = await freshKv(tmpDir);
    expect(kvGet("constructor")).toBeUndefined();
    kvSet("__proto__", '{"fdv2_cats":[1]}');
    expect(kvGet("fdv2_cats")).toBeUndefined();
    expect(kvGet("__proto__")).toBe('{"fdv2_cats":[1]}');
  });

  it("rejects path-traversal keys (raw and pre-decoded)", async () => {
    const { isValidKvKey } = await freshKv(tmpDir);
    expect(isValidKvKey("../../etc/passwd")).toBe(false);
    expect(isValidKvKey("../../x")).toBe(false);
    expect(isValidKvKey("a/b")).toBe(false);
    expect(isValidKvKey("a\\b")).toBe(false);
    expect(isValidKvKey("a.b")).toBe(false);
    expect(isValidKvKey("")).toBe(false);
  });

  it("rejects reserved prefixes owned by other ledger files", async () => {
    const { isValidKvKey } = await freshKv(tmpDir);
    expect(isValidKvKey("tx_2026-07")).toBe(false);
    expect(isValidKvKey("meta_2026-07")).toBe(false);
  });

  it("reserves only ledger prefixes — no other module's filenames (ORGME-FOOD-ROOT)", async () => {
    // A module prefix on this list couples the ledger to that module's files;
    // the module should get its own directory instead.
    const { RESERVED_KV_PREFIXES } = await freshKv(tmpDir);
    expect([...RESERVED_KV_PREFIXES]).toEqual(["tx_", "meta_"]);
  });
});

describe("core/kv read/write/delete", () => {
  let tmpDir: string;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "finance-kv-test-"));
  });

  it("round-trips a valid key to its own file under the data root", async () => {
    const kv = await freshKv(tmpDir);
    kv.kvSet("test_kv_key", JSON.stringify({ a: 1 }));
    expect(kv.kvGet("test_kv_key")).toBe(JSON.stringify({ a: 1 }));
    expect(fs.existsSync(path.join(tmpDir, "test_kv_key.json"))).toBe(true);
  });

  it("throws on a traversal key and writes nothing outside the data root", async () => {
    const kv = await freshKv(tmpDir);
    expect(() => kv.kvSet("../../evil", JSON.stringify("x"))).toThrow();
    const outside = path.join(path.dirname(tmpDir), "evil.json");
    expect(fs.existsSync(outside)).toBe(false);
  });

  it("throws for a reserved-prefix key on set/get/del", async () => {
    const kv = await freshKv(tmpDir);
    expect(() => kv.kvSet("meta_2026-07", JSON.stringify([]))).toThrow();
    expect(() => kv.kvGet("meta_2026-07")).toThrow();
    expect(() => kv.kvDel("meta_2026-07")).toThrow();
    expect(fs.existsSync(path.join(tmpDir, "meta_2026-07.json"))).toBe(false);
  });

  it("throws when the value is not a JSON-encoded string", async () => {
    const kv = await freshKv(tmpDir);
    expect(() => kv.kvSet("test_kv_key", undefined as unknown as string)).toThrow();
  });
});

describe("initFinanceKvFromDisk sweep", () => {
  let tmpDir: string;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "finance-kv-test-"));
  });

  it("loads legitimate KV files but excludes tx_/meta_ sidecar files", async () => {
    fs.writeFileSync(path.join(tmpDir, "fdv2_cats.json"), JSON.stringify([{ id: "a" }]));
    fs.writeFileSync(path.join(tmpDir, "meta_2026-07.json"), JSON.stringify([{ txId: "x" }]));
    fs.writeFileSync(path.join(tmpDir, "tx_2026-07.json"), JSON.stringify([{ txId: "y" }]));

    const kv = await freshKv(tmpDir);
    kv.initFinanceKvFromDisk();

    expect(kv.kvGet("fdv2_cats")).toBe(JSON.stringify([{ id: "a" }]));
    expect("meta_2026-07" in kv.db).toBe(false);
    expect("tx_2026-07" in kv.db).toBe(false);

    // Sidecar files must be left untouched on disk.
    expect(fs.existsSync(path.join(tmpDir, "meta_2026-07.json"))).toBe(true);
  });
});

// ── Unreadable KV files (ORGME-UNREADABLE-OVERWRITE) ─────────────────────────
//
// `initFinanceKvFromDisk` used to skip an unparseable file silently; the key
// then counted as missing, and `seedDefaults` wrote the seed categories over a
// hand-edited `fdv2_cats.json` at the next start — custom categories and
// budgets gone, with one "Seeded default categories." line as the only trace.

describe("unreadable KV files are errors, never missing", () => {
  const BROKEN = '[{"id":"kita","label":"Kita-Beitrag","budgetCents":38500},]';
  let tmpDir: string;
  let errorSpy: ReturnType<typeof vi.spyOn>;
  let logSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "finance-kv-unreadable-"));
    errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    logSpy = vi.spyOn(console, "log").mockImplementation(() => {});
  });

  afterEach(() => {
    errorSpy.mockRestore();
    logSpy.mockRestore();
  });

  it("is left out at startup, reported on read, never written over, and picked up once repaired", async () => {
    const file = path.join(tmpDir, "fdv2_cats.json");
    fs.writeFileSync(file, BROKEN);
    const kv = await freshKv(tmpDir);
    kv.initFinanceKvFromDisk();

    expect("fdv2_cats" in kv.db).toBe(false);
    expect(String(errorSpy.mock.calls[0]?.[0])).toContain("fdv2_cats.json ist beschädigt");
    expect(() => kv.kvGet("fdv2_cats")).toThrow(/fdv2_cats\.json ist beschädigt/);
    expect(() => kv.kvSet("fdv2_cats", "[]")).toThrow(/fdv2_cats\.json ist beschädigt/);
    expect(fs.readFileSync(file, "utf8")).toBe(BROKEN);

    fs.writeFileSync(file, '[{"id":"kita"}]'); // repaired by hand
    expect(kv.kvGet("fdv2_cats")).toBe('[{"id":"kita"}]');
  });

  it("seedDefaults never seeds over it, and still seeds a document that is missing", async () => {
    const file = path.join(tmpDir, "fdv2_cats.json");
    fs.writeFileSync(file, BROKEN);
    const kv = await freshKv(tmpDir);
    kv.initFinanceKvFromDisk();
    const { seedDefaults } = await import("./seed.ts");

    seedDefaults();

    expect(fs.readFileSync(file, "utf8")).toBe(BROKEN);
    expect(fs.existsSync(path.join(tmpDir, "fdv2_cat_rules.json"))).toBe(true);
  });
});
