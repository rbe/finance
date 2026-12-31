import type { Transaction, TxMeta, TxRow, MonthKey } from "../../shared/kernel/types.ts";

/**
 * Resolve the accounting month for a transaction. Honours `TxMeta.logicalMonth`
 * when set (Phase 2, ADR-0014); otherwise falls back to the calendar month
 * derived from `tx.date`. Stats grouping must always go through this helper —
 * never `tx.date.slice(0, 7)` directly.
 */
export const monthOf = (tx: Transaction, meta: TxMeta | undefined): MonthKey =>
  meta?.logicalMonth ?? tx.date.slice(0, 7);

/**
 * `monthOf` for an already-joined wire row. `TxRow` carries the sidecar's
 * `logicalMonth` (see `joinRow` in `statsRoutes.ts`), so no meta lookup is
 * needed — but the rule is the same one ADR-0014 decision 3 states: stats code
 * must never reach for `row.date.slice(0, 7)` on its own. Passing
 * `monthOf(row, undefined)` is the bug this helper exists to prevent: it
 * discards a `logicalMonth` that is already on the row.
 */
export const monthOfRow = (row: TxRow): MonthKey => row.logicalMonth ?? row.date.slice(0, 7);
