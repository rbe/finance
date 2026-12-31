import { createHash } from "node:crypto";
import { adjacentMonths } from "./statsQueries.ts";
import { readTxRows } from "./tx.ts";
import type { MonthKey } from "../../shared/kernel/types.ts";

/**
 * A booking as the assistant names it: the first 12 hex characters of the
 * SHA-256 of its `txId` (ADR-0013). The model never sees the `txId`; a write
 * tool resolves the reference back by scanning one month's bank rows.
 */
export function bookingRef(txId: string): string {
  return createHash("sha256").update(txId).digest("hex").slice(0, 12);
}

export const BOOKING_REF_RE = /^[0-9a-f]{12}$/;

export type BookingLookup =
  { ok: true; month: MonthKey; txId: string } | { ok: false; error: string };

/**
 * Resolves `{ month, ref }` to the booking's bank month and `txId`. The month
 * is the one of the booking's `date`; the neighbouring months are read too,
 * because a booking the Haushaltsbuch lists under another logical month
 * (ADR-0014) keeps its sidecar in the month of its date. An unknown or
 * ambiguous reference is an error, never a guess.
 */
export function findBookingByRef(month: MonthKey, ref: string): BookingLookup {
  const hits: { month: MonthKey; txId: string }[] = [];
  for (const m of [month, ...adjacentMonths(month)])
    for (const row of readTxRows(m))
      if (bookingRef(row.txId) === ref) hits.push({ month: m, txId: row.txId });
  if (hits.length === 0)
    return {
      ok: false,
      error: `No booking with reference ${ref} in ${month}. Use the reference and the month of the booking's date from list_transactions.`,
    };
  if (hits.length > 1) return { ok: false, error: `Reference ${ref} is ambiguous.` };
  return { ok: true, ...hits[0] };
}
