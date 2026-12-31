/**
 * Validation for the per-record transaction endpoints (ADR-0017).
 *
 * A bank row is canonical and immutable-by-intent (ADR-0013): it carries
 * banking facts only. These validators therefore reject unknown keys outright,
 * so user intent (`cat`, `planned`, …) can never be smuggled onto a bank row —
 * that state belongs in the `TxMeta` sidecar.
 *
 * Money is signed integer cents (ADR-0016); `amountCents` is checked with
 * `Number.isInteger`, never parsed from a decimal string.
 *
 * Messages are German: the client renders `{ error }` directly (see
 * ADR-0004 decision 4).
 */

import { monthKeyOf } from "../../shared/kernel/dateKey.ts";
import type { MonthKey, Transaction } from "../../shared/kernel/types.ts";
import { MONTH_KEY_RE, isDateKey } from "../../shared/kernel/dateKey.ts";

/**
 * A month key naming a REAL month. `\d{2}` alone accepted `00` and `13`–`99`,
 * so `PUT /api/tx/2026-13` answered 200 and created `tx_2026-13.json`; the
 * dashboard picks `months[0]` after `sort().reverse()`, so the app then opened
 * on a month that cannot exist. Re-exported from the shared kernel definition
 * so the ledger and calendar surfaces cannot drift apart again.
 */
export const MONTH_RE = MONTH_KEY_RE;

/** Optional CAMT/import metadata fields — all `string` when present. */
const OPTIONAL_STRING_KEYS = [
  "_payMethod",
  "_remit",
  "_remitStrd",
  "_valDate",
  "_mndtId",
  "_e2eId",
  "_bankRef",
  "_txCd",
  "_ultCdtr",
  "_cdtrNm",
  "_dbtrNm",
  "_cdtrIban",
  "_cdtrBic",
  "_dbtrIban",
  "_dbtrBic",
  "_ccy",
  "_purp",
  "_sts",
  "_addl",
] as const;

const KNOWN_KEYS = new Set<string>([
  "txId",
  "date",
  "desc",
  "amountCents",
  ...OPTIONAL_STRING_KEYS,
]);

export type Validated<T> = { ok: true; value: T } | { ok: false; error: string };

const fail = (error: string): Validated<never> => ({ ok: false, error });

/**
 * A calendar date key that also names a real day (rejects `2026-02-30`).
 * The shared kernel definition, so the ledger and the capture parser agree on
 * what a date is.
 */
const isRealDateKey = isDateKey;

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function checkOptionalStrings(body: Record<string, unknown>): string | null {
  for (const k of OPTIONAL_STRING_KEYS) {
    if (k in body && typeof body[k] !== "string") return `Feld "${k}" muss ein String sein`;
  }
  return null;
}

function checkUnknownKeys(body: Record<string, unknown>): string | null {
  for (const k of Object.keys(body)) {
    if (!KNOWN_KEYS.has(k))
      return `Unbekanntes Feld "${k}" — Nutzerangaben gehören in das TxMeta-Sidecar`;
  }
  return null;
}

/**
 * Validate the body of `POST /api/tx/:month`. Requires the full row: `txId`,
 * `date` (inside `month`), `desc`, and an integer `amountCents`.
 */
export function validateNewTx(body: unknown, month: MonthKey): Validated<Transaction> {
  if (!isPlainObject(body)) return fail("Objekt erwartet");

  const unknownKey = checkUnknownKeys(body);
  if (unknownKey) return fail(unknownKey);

  if (typeof body.txId !== "string" || body.txId.length === 0) return fail("txId ist erforderlich");
  if (!isRealDateKey(body.date))
    return fail("date muss ein gültiges Datum im Format YYYY-MM-DD sein");
  if (monthKeyOf(body.date) !== month) return fail(`date muss im Monat ${month} liegen`);
  if (typeof body.desc !== "string") return fail("desc ist erforderlich");
  if (!Number.isInteger(body.amountCents))
    return fail("amountCents muss eine ganze Zahl in Cent sein");

  const strErr = checkOptionalStrings(body);
  if (strErr) return fail(strErr);

  return { ok: true, value: body as unknown as Transaction };
}

/**
 * Validate the body of `PATCH /api/tx/:month/:txId`.
 *
 * Two rejections are structural rather than cosmetic:
 * - a `txId` that differs from the path segment (identity is immutable —
 *   ADR-0013), and
 * - a `date` outside `:month`, because a cross-month move would have to
 *   rewrite two tx files plus two sidecars and cannot be made atomic here
 *   (ADR-0017 — use `DELETE` + `POST` instead).
 */
export function validateTxPatch(
  body: unknown,
  month: MonthKey,
  txId: string,
): Validated<Partial<Omit<Transaction, "txId">>> {
  if (!isPlainObject(body)) return fail("Objekt erwartet");

  const unknownKey = checkUnknownKeys(body);
  if (unknownKey) return fail(unknownKey);

  if ("txId" in body && body.txId !== txId) return fail("txId ist unveränderlich");

  if ("date" in body) {
    if (!isRealDateKey(body.date))
      return fail("date muss ein gültiges Datum im Format YYYY-MM-DD sein");
    if (monthKeyOf(body.date) !== month)
      return fail(
        `Monatswechsel per PATCH nicht unterstützt — Buchung löschen und im Zielmonat neu anlegen (aktuell ${month})`,
      );
  }

  if ("desc" in body && typeof body.desc !== "string") return fail("desc muss ein String sein");
  if ("amountCents" in body && !Number.isInteger(body.amountCents))
    return fail("amountCents muss eine ganze Zahl in Cent sein");

  const strErr = checkOptionalStrings(body);
  if (strErr) return fail(strErr);

  const { txId: _ignored, ...patch } = body;
  return { ok: true, value: patch as Partial<Omit<Transaction, "txId">> };
}
