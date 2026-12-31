import fs from "fs";
import path from "path";
import { getLedgerDataRoot } from "../core/ledgerDataRoot.ts";
import { isJsonArray, readJsonFile, writeJsonFile } from "../core/dataFile.ts";
import { deleteMetaMonth, deleteMetaForTx, readMetaMonth, writeMetaMonth } from "./meta.ts";
import type { MonthKey, Transaction } from "../../shared/kernel/types.ts";

export function txFile(month: string): string {
  return path.join(getLedgerDataRoot(), `tx_${month}.json`);
}

/**
 * The month's rows; `[]` only when the file does not exist. An unreadable
 * file throws `UnreadableDataFileError` — it used to read as `[]`, and the
 * next write then replaced the whole month (ORGME-UNREADABLE-OVERWRITE).
 */
export function readTxMonth(month: string): unknown[] {
  return readJsonFile<unknown[]>(txFile(month), [], isJsonArray);
}

/** Refuses (throws) rather than replace a month file it cannot read. */
export function writeTxMonth(month: string, txs: unknown[]): void {
  writeJsonFile(txFile(month), txs, isJsonArray);
}

export function listTxMonths(): string[] {
  const root = getLedgerDataRoot();
  if (!fs.existsSync(root)) return [];
  return fs
    .readdirSync(root)
    .filter((f) => /^tx_\d{4}-\d{2}\.json$/.test(f))
    .map((f) => f.slice(3, 10))
    .sort();
}

export function deleteTxMonth(month: string): void {
  const f = txFile(month);
  if (fs.existsSync(f)) fs.unlinkSync(f);
  deleteMetaMonth(month);
}

// ── Per-record mutations (ADR-0017) ──────────────────────────────────────────
//
// Each helper is a read-modify-write inside a single synchronous call: the
// month file is read, the array is edited in memory, and the whole file is
// replaced through `atomicWriteFileSync`. Node's single-threaded event loop
// means no other request can interleave between the read and the write, and
// the atomic rename means a crash never leaves a partial month on disk. This
// is what makes a per-record endpoint safe without a lock — and what the old
// client-side read-modify-write over `PUT /api/tx/:month` could not offer,
// because *its* read and write were two round-trips with a window in between.

/** Month rows as `Transaction[]` (the on-disk array is always bank rows). */
export function readTxRows(month: MonthKey): Transaction[] {
  return readTxMonth(month) as Transaction[];
}

/**
 * Append one row to `month`. Returns `"conflict"` when `tx.txId` already
 * exists in that month (caller maps to `409`) — the file is left untouched.
 */
export function createTxInMonth(month: MonthKey, tx: Transaction): Transaction | "conflict" {
  const rows = readTxRows(month);
  if (rows.some((r) => r.txId === tx.txId)) return "conflict";
  rows.push(tx);
  writeTxMonth(month, rows);
  return tx;
}

/**
 * Merge `patch` into the row identified by `txId`. Returns `null` when the row
 * does not exist (caller maps to `404`). `txId` is never taken from the patch;
 * every other field of the stored row that the patch does not mention is
 * carried over byte-identically.
 */
export function patchTxInMonth(
  month: MonthKey,
  txId: string,
  patch: Partial<Omit<Transaction, "txId">>,
): Transaction | null {
  const rows = readTxRows(month);
  const idx = rows.findIndex((r) => r.txId === txId);
  if (idx < 0) return null;
  const next: Transaction = { ...rows[idx], ...patch, txId };
  rows[idx] = next;
  writeTxMonth(month, rows);
  return next;
}

/**
 * Delete one row and its meta sidecar entry (ADR-0017: the pairing is
 * server-side so a client can never leave an orphan annotation behind).
 * Returns `false` when the row does not exist — the sidecar is then left
 * alone, because a meta row without its bank row is not this call's business.
 */
/**
 * Delete several rows of one month with their sidecar entries, reading and
 * writing each file once. Returns how many of `txIds` were stored. Like
 * {@link deleteTxFromMonth}, an unreadable sidecar throws before anything is
 * written.
 */
export function deleteTxsFromMonth(month: MonthKey, txIds: ReadonlySet<string>): number {
  const rows = readTxRows(month);
  const next = rows.filter((r) => !txIds.has(r.txId));
  const removed = rows.length - next.length;
  if (removed === 0) return 0;
  const metas = readMetaMonth(month);
  writeTxMonth(month, next);
  writeMetaMonth(
    month,
    metas.filter((m) => !txIds.has(m.txId)),
  );
  return removed;
}

export function deleteTxFromMonth(month: MonthKey, txId: string): boolean {
  const rows = readTxRows(month);
  const next = rows.filter((r) => r.txId !== txId);
  if (next.length === rows.length) return false;
  // Read the sidecar before writing anything: if it is unreadable this throws
  // with both files untouched, instead of deleting the row and then failing
  // on its annotation.
  readMetaMonth(month);
  writeTxMonth(month, next);
  deleteMetaForTx(month, txId);
  return true;
}
