// ── Money: integer cents (ADR-0016) ─────────────────────────────────────────
//
// Every monetary value in OrgMe is a **signed integer number of cents**. Field
// names carry the unit (`amountCents`, `budgetCents`, `spentCents`, …) so a
// stale float euro value cannot be mistaken for a valid amount.
//
// The **no-float invariant**: no monetary value is ever produced by, or passed
// through, floating-point arithmetic. Parsing goes string → integer directly;
// all sums, averages and projections are integer arithmetic; the only division
// by 100 in the whole codebase happens inside `fmtCents`, at the display
// boundary, where the result is immediately rounded to two fraction digits.

/** A signed integer number of cents. Documentation alias — TS has no newtype. */
export type Cents = number;

/**
 * Round a fractional cent value to a whole cent, **half away from zero**.
 *
 * `Math.round` is asymmetric on negative halves (`Math.round(-1000.5)` is
 * `-1000`, but `Math.round(1000.5)` is `1001`), which would make an expense
 * series and its mirrored income series average to different magnitudes. Every
 * place a mean or a rate produces a fraction of a cent goes through this.
 */
export function roundCents(value: number): Cents {
  return value < 0 ? -Math.round(-value) : Math.round(value);
}

/**
 * Parse a **machine** decimal string (CAMT `<Amt>`, JSON, CSV: `"12.34"`,
 * `"-0.5"`, `"1234"`) into integer cents **without a float round-trip**.
 *
 * `parseFloat(s) * 100` is not safe: `parseFloat("19.99") * 100` evaluates to
 * `1998.9999999999998`, and `Math.round` of it only papers over the problem —
 * for larger magnitudes the error grows past half a cent. This function never
 * builds a fractional double: it slices the digit string.
 *
 * More than two fractional digits are rounded half-away-from-zero on the third
 * digit (CAMT permits up to five decimals; EUR bookings carry two).
 *
 * @returns integer cents, or `NaN` when `raw` is not a plain decimal number.
 *   An empty/whitespace-only string yields `0` (CAMT absent-value convention).
 */
export function parseDecimalToCents(raw: string | null | undefined): Cents {
  const s = String(raw ?? "").trim();
  if (!s) return 0;
  const m = /^([+-]?)(\d*)(?:\.(\d*))?$/.exec(s);
  if (!m) return NaN;
  const whole = m[2] ?? "";
  const frac = m[3] ?? "";
  if (!whole && !frac) return NaN; // "", ".", "-" and friends
  // Two-digit cent part, zero-padded ("5" → "50", "" → "00").
  const centPart = (frac + "00").slice(0, 2);
  let cents = Number(whole || "0") * 100 + Number(centPart);
  // Round on the third fractional digit, half away from zero.
  if (frac.length > 2 && frac.charCodeAt(2) >= 53 /* "5" */) cents += 1;
  return m[1] === "-" ? -cents : cents;
}

/**
 * Inverse of {@link parseDecimalToCents} for the canonical two-decimal machine
 * form (`-1999` → `"-19.99"`). Exact for any integer cents: built from integer
 * division and remainder, never from `cents / 100`.
 *
 * **Load-bearing:** the CAMT fallback `txId` hashes this string. It reproduces
 * `amount.toFixed(2)` of the pre-ADR-0016 float representation byte-for-byte,
 * so converting the ledger to cents does not change any existing `txId`.
 */
export function centsToDecimalString(cents: Cents): string {
  const n = Math.trunc(cents);
  const abs = Math.abs(n);
  const whole = Math.trunc(abs / 100);
  const rest = abs % 100;
  return `${n < 0 ? "-" : ""}${whole}.${String(rest).padStart(2, "0")}`;
}

/**
 * Parse **German user input** (`"12,34"`, `"1.234,56"`, `"-5"`, `"12,34 €"`)
 * into integer cents.
 *
 * Separator rules, in order:
 * 1. A comma is always the decimal separator; dots before it are thousands
 *    separators (`"1.234,56"` → `123456`).
 * 2. With no comma, dots are thousands separators only when they form full
 *    German groups (`"1.234"` → `123400`, i.e. 1234 €). Otherwise the dot is
 *    read as a decimal point (`"12.34"` → `1234`), so a user typing the
 *    machine form still gets what they meant.
 *
 * A leading minus may be any of the dashes a copied string can carry: the app
 * renders its own amounts through {@link fmtCents}, whose `"−19,99 €"` output uses
 * U+2212 MINUS SIGN (and a U+00A0 NBSP before the euro sign, shown here as a
 * plain space so the comment stays free of irregular whitespace). Pasted text
 * often carries U+2010/U+2011 (non-breaking)
 * hyphens or an en dash. All of them fold to ASCII `-` before parsing, so
 * copying an amount out of a transaction row and back into an amount field
 * round-trips instead of being rejected with no hint.
 *
 * @returns integer cents, or `null` for empty or unparseable input — callers
 *   should reject rather than silently substitute `0`.
 */
export function parseGermanAmountToCents(input: string | null | undefined): Cents | null {
  let s = String(input ?? "")
    // U+2212 MINUS SIGN, U+2010..U+2015 hyphen/non-breaking hyphen/figure dash/
    // en dash/em dash/horizontal bar → ASCII "-".
    .replace(/[\u2212\u2010-\u2015]/g, "-")
    .replace(/[\s\u00a0€]/g, "")
    .trim();
  if (!s) return null;
  if (s.includes(",")) {
    s = s.replace(/\./g, "").replace(",", ".");
  } else if (/^[+-]?\d{1,3}(\.\d{3})+$/.test(s)) {
    s = s.replace(/\./g, ""); // pure thousands grouping, no decimal part
  }
  const cents = parseDecimalToCents(s);
  return Number.isFinite(cents) ? cents : null;
}

/**
 * Render integer cents as a plain German decimal for an `<input>` value
 * (`-1999` → `"-19,99"`). No currency symbol, no thousands separators — the
 * value must round-trip through {@link parseGermanAmountToCents}.
 */
export function centsToGermanInput(cents: Cents): string {
  return centsToDecimalString(cents).replace(".", ",");
}

const EUR_DE = new Intl.NumberFormat("de-DE", {
  style: "currency",
  currency: "EUR",
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

/**
 * Format integer cents as German currency: `-1999` → `"−19,99 €"`.
 *
 * @param sign when `true`, positive values are prefixed with `+`.
 *
 * This is the **only** place money is divided by 100. `cents / 100` is a double
 * whose nearest-value rounding is recovered exactly by the formatter's two
 * fraction digits for any magnitude the ledger can hold, and the result is a
 * display string that no arithmetic ever reads back.
 */
export const fmtCents = (cents: Cents, sign = false): string => {
  const n = Math.trunc(cents);
  const body = EUR_DE.format(Math.abs(n) / 100);
  if (n < 0) return "−" + body;
  return sign ? "+" + body : body;
};
