import fs from "fs";
import path from "path";
import { getLedgerDataRoot } from "../core/ledgerDataRoot.ts";
import { isJsonArray, readJsonFile, writeJsonFile } from "../core/dataFile.ts";
import type { TxMeta, MonthKey } from "../../shared/kernel/types.ts";

export function metaFile(month: MonthKey): string {
  return path.join(getLedgerDataRoot(), `meta_${month}.json`);
}

/**
 * The month's sidecar; `[]` only when the file does not exist. An unreadable
 * file throws `UnreadableDataFileError` (ORGME-UNREADABLE-OVERWRITE).
 */
export function readMetaMonth(month: MonthKey): TxMeta[] {
  return readJsonFile<TxMeta[]>(metaFile(month), [], isJsonArray);
}

/** Refuses (throws) rather than replace a sidecar file it cannot read. */
export function writeMetaMonth(month: MonthKey, metas: TxMeta[]): void {
  writeJsonFile(metaFile(month), metas, isJsonArray);
}

export function deleteMetaMonth(month: MonthKey): void {
  const f = metaFile(month);
  if (fs.existsSync(f)) fs.unlinkSync(f);
}

export function readMetaMap(month: MonthKey): Map<string, TxMeta> {
  return new Map(readMetaMonth(month).map((m) => [m.txId, m]));
}

export function patchMetaForTx(
  month: MonthKey,
  txId: string,
  patch: Partial<Omit<TxMeta, "txId">>,
): TxMeta {
  const metas = readMetaMonth(month);
  const idx = metas.findIndex((m) => m.txId === txId);
  const next: TxMeta = idx >= 0 ? { ...metas[idx], ...patch, txId } : { txId, ...patch };
  if (idx >= 0) metas[idx] = next;
  else metas.push(next);
  writeMetaMonth(month, metas);
  return next;
}

export function deleteMetaForTx(month: MonthKey, txId: string): boolean {
  const metas = readMetaMonth(month);
  const next = metas.filter((m) => m.txId !== txId);
  if (next.length === metas.length) return false;
  writeMetaMonth(month, next);
  return true;
}

/**
 * A `catOverride` without a `catSource` is the owner's pick, so it is stored
 * as `"manual"`, which no keyword edit recomputes (ORGME-CAT-PROVENANCE). The
 * meta `PATCH` route and the assistant's booking tools share this rule.
 */
export function withManualCatSource(
  patch: Partial<Omit<TxMeta, "txId">>,
): Partial<Omit<TxMeta, "txId">> {
  return patch.catOverride !== undefined && patch.catSource === undefined
    ? { ...patch, catSource: "manual" as const }
    : patch;
}
