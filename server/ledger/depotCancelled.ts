import { readTxRows } from "./tx.ts";
import type { DepotCancellation } from "./depotCsvParser.ts";
import type { CancelledStoredTx, MonthKey } from "../../shared/kernel/types.ts";

/**
 * The stored rows that an export lists as „storniert“ (ADR-0021 decision 7):
 * each cancellation is looked up by its id in the month of its Datum. Reads
 * each month once and writes nothing; a cancellation no import stored gives
 * nothing.
 */
export function findCancelledStored(cancellations: DepotCancellation[]): CancelledStoredTx[] {
  const byMonth = new Map<MonthKey, Set<string>>();
  for (const { txId, date } of cancellations) {
    const month = date.slice(0, 7) as MonthKey;
    byMonth.set(month, (byMonth.get(month) ?? new Set()).add(txId));
  }
  const found: CancelledStoredTx[] = [];
  for (const [month, ids] of byMonth) {
    for (const t of readTxRows(month)) {
      if (!ids.has(t.txId)) continue;
      found.push({
        month,
        txId: t.txId,
        date: t.date,
        amountCents: t.amountCents,
        desc: t.desc,
      });
    }
  }
  return found.sort((a, b) => a.date.localeCompare(b.date));
}
