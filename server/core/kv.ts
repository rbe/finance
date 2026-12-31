import fs from "fs";
import path from "path";
import { getLedgerDataRoot } from "./ledgerDataRoot.ts";
import { UnreadableDataFileError, isAnyJson, readJsonFile, writeJsonFile } from "./dataFile.ts";
import { logFailure } from "./logFailure.ts";

/** No prototype: `__proto__` and `constructor` have the shape of a KV key. */
export const db: Record<string, unknown> = Object.create(null) as Record<string, unknown>;

let financeKvInitialized = false;

/** Strict KV key shape: no dots, no slashes, no path-traversal characters. */
const KV_KEY_RE = /^[A-Za-z0-9_-]+$/;

/**
 * Filename prefixes owned by other **ledger** files that live beside the KV
 * documents in `finance/` but are persisted directly (not via kvSet/kvGet).
 * These must never be accepted as KV keys and must never be swept into the
 * KV map at startup:
 * - `tx_`   — monthly transaction files (server/ledger/*)
 * - `meta_` — tx meta sidecar files (server/ledger/meta.ts)
 *
 * Only ledger names belong here: the ledger's core KV does not hard-code
 * another module's filenames. A module with files of its own gets its own root.
 */
export const RESERVED_KV_PREFIXES = ["tx_", "meta_"] as const;

/** True when `key` is safe to use as a KV key (route + file name). */
export function isValidKvKey(key: unknown): key is string {
  if (typeof key !== "string" || key.length === 0) return false;
  if (!KV_KEY_RE.test(key)) return false;
  if (RESERVED_KV_PREFIXES.some((prefix) => key.startsWith(prefix))) {
    return false;
  }
  return true;
}

/** Throws if `key` is not a valid KV key. Defense-in-depth for callers that bypass route validation. */
function assertValidKvKey(key: string): void {
  if (!isValidKvKey(key)) {
    throw new Error(`Invalid KV key: ${key}`);
  }
}

function kvFile(key: string): string {
  assertValidKvKey(key);
  return path.join(getLedgerDataRoot(), `${key}.json`);
}

/**
 * Load ledger KV JSON from disk (call once after setLedgerDataRoot).
 *
 * A file that cannot be parsed is logged and **left out of `db`** — and, since
 * it still exists on disk, `kvGet` reports it as an error, `kvSet` refuses to
 * replace it, and `seedDefaults` does not seed over it
 * (ORGME-UNREADABLE-OVERWRITE). It used to be skipped silently, after which
 * the seed replaced a hand-edited `fdv2_cats.json` at startup.
 */
export function initFinanceKvFromDisk(): void {
  if (financeKvInitialized) return;
  financeKvInitialized = true;

  const root = getLedgerDataRoot();
  fs.mkdirSync(root, { recursive: true });

  if (!fs.existsSync(root)) return;
  for (const file of fs.readdirSync(root)) {
    if (!/^.+\.json$/.test(file)) continue;
    const key = file.slice(0, -5);
    // Files owned by other ledger subsystems (tx_, meta_) are not KV entries
    // and must not be swept into `db`.
    if (!isValidKvKey(key)) continue;
    if (key in db) continue;
    try {
      db[key] = readJsonFile(path.join(root, file), undefined, isAnyJson);
    } catch (e) {
      if (!(e instanceof UnreadableDataFileError)) throw e;
      logFailure(`[kv] ${e.message}`, e.cause);
    }
  }
}

/** True when `key` has a file on disk, readable or not. */
export function kvFileExists(key: string): boolean {
  return fs.existsSync(kvFile(key));
}

/**
 * The stored value as a JSON string, or `undefined` when the key has no file.
 * Throws `UnreadableDataFileError` for a file that exists but cannot be
 * parsed; once the owner has repaired it, the next call picks it up without a
 * restart.
 */
export function kvGet(key: string): string | undefined {
  assertValidKvKey(key);
  if (!(key in db)) {
    const value: unknown = readJsonFile(kvFile(key), undefined, isAnyJson);
    if (value === undefined) return undefined;
    db[key] = value;
  }
  return JSON.stringify(db[key]);
}

/** Refuses (throws) rather than replace a KV file it cannot read. */
export function kvSet(key: string, value: string): void {
  assertValidKvKey(key);
  if (typeof value !== "string") {
    throw new Error("KV value must be a JSON-encoded string");
  }
  const parsed: unknown = JSON.parse(value);
  writeJsonFile(kvFile(key), parsed, isAnyJson);
  db[key] = parsed;
}

export function kvDel(key: string): void {
  assertValidKvKey(key);
  delete db[key];
  try {
    fs.unlinkSync(kvFile(key));
  } catch {
    /* missing file */
  }
}
