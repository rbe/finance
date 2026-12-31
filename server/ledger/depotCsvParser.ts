import { createHash } from "node:crypto";
import type { Transaction, TxMeta, ParseMeta } from "../../shared/kernel/types.ts";
import { parseGermanAmountToCents } from "../../shared/kernel/money.ts";
import { importMetaFor, type ImportRules } from "./importMeta.ts";
import { UNKNOWN_CSV_FORMAT } from "./cardCsvParser.ts";
import {
  DEPOT_DEPOSIT_DESC,
  DEPOT_PAY_METHOD,
  DEPOT_PAYOUT_DESC,
  DEPOT_TRADE_MARKER,
  depotDividendDesc,
  depotHoldingText,
  depotOrderDesc,
  depotSettlementDesc,
  type DepotOrderSide,
} from "../../shared/ledger/depot.ts";

// Depot cash-account CSV (ADR-0021): the „Kontoumsätze“ export of the owner's
// depot bank. UTF-8 with BOM, `;`-separated, fields not quoted, decimal comma
// with thousands dot, dates `dd.mm.yyyy`, roughly oldest row first (the parser
// sorts by Datum). Nothing else is accepted: a CSV without this exact header
// is refused rather than guessed at.

/** The header the export starts with, field by field. */
export const DEPOT_CSV_HEADER = [
  "Datum",
  "Valuta",
  "Betrag",
  "Betrag storniert",
  "Status",
  "Verwendungszweck",
  "IBAN",
] as const;

const HEADER_LINE = DEPOT_CSV_HEADER.join(";");
// The fields before and after the Verwendungszweck.
const LEAD = 5;

/**
 * The marker a purchase, a sale and a securities settlement carry in `_addl`.
 * Money that becomes shares is neither spent nor earned, so one keyword in a
 * neutral category (ADR-0019) takes these rows out of the totals. Dividends
 * and tax refunds do not carry it: they are income. Defined next to its
 * reader `depotBookingOf` (ADR-0023).
 */
export { DEPOT_TRADE_MARKER };

export class DepotCsvParseError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "DepotCsvParseError";
  }
}

const stripBom = (text: string) => (text.charCodeAt(0) === 0xfeff ? text.slice(1) : text);

/** True when the text starts with the depot export's header line. */
export function isDepotCsv(text: string): boolean {
  return (stripBom(text).split(/\r?\n/, 1)[0] ?? "") === HEADER_LINE;
}

// `dd.mm.yyyy` → `yyyy-mm-dd`, or null when it is not a real day.
function isoDate(s: string): string | null {
  const m = /^(\d{2})\.(\d{2})\.(\d{4})$/.exec(s.trim());
  if (!m) return null;
  const iso = `${m[3]}-${m[2]}-${m[1]}`;
  const t = new Date(`${iso}T00:00:00Z`);
  return Number.isNaN(t.getTime()) || t.toISOString().slice(0, 10) !== iso ? null : iso;
}

// The one shape the export writes a Betrag in: `-1.234,56`. Anything else
// („12,345“, „1.234“, „12.5“) is refused, not rounded or rescaled.
const AMOUNT = /^-?\d{1,3}(?:\.\d{3})*,\d{2}$/;

const IBAN = "[A-Z]{2}\\d{2}[A-Z0-9]{11,30}";
const IBAN_ONLY = new RegExp(`^${IBAN}$`);
const QTY = "(\\d[\\d.]*(?:,\\d+)?)";
// A sale's quantity is followed by „ -“.
const RE = {
  deposit: new RegExp(`^Gutschrift: (?:.*? )?(${IBAN})(?: \\S+(?: (.*))?)?$`),
  // With or without a colon after „Referenzkonto“; the bank writes both.
  payout: new RegExp(`^(?:.*? )?(${IBAN}) \\S+ Auszahlung auf Referenzkonto:?(?: (.*))?$`),
  order: new RegExp(
    `^Order Nr (\\d+) ISIN \\S+ - (Kauf|Verkauf) \\((.+) ISIN (\\S+) STK ${QTY}(?: -)?\\)$`,
  ),
  fraction: new RegExp(
    `^Bruchstücke-Order zu ISIN \\S+ - (Kauf|Verkauf) \\((.+) ISIN (\\S+) STK ${QTY}(?: -)?\\)$`,
  ),
  dividend: new RegExp(`^Coupons/Dividende: (.+) ISIN (\\S+) STK ${QTY}(?: \\S+)?$`),
  settlement: new RegExp(
    `^WP-Abrechnung (Kauf|Verkauf): (.+) ISIN (\\S+) STK ${QTY}(?: -)?(?: \\S+)?$`,
  ),
};

type Mapped = Pick<Transaction, "desc"> &
  Partial<Pick<Transaction, "_remit" | "_addl" | "_cdtrIban" | "_dbtrIban">>;

// The other account's IBAN goes where `counterpartyIban` looks for it: the
// creditor's on a debit, the debtor's on a credit.
const counterparty = (amountCents: number, iban: string) =>
  amountCents < 0 ? { _cdtrIban: iban } : { _dbtrIban: iban };

/**
 * One Verwendungszweck (whitespace already collapsed) → the fields it gives.
 * A text of no known kind is kept as it is: a new kind of booking must not
 * stop the import.
 */
function mapPurpose(text: string, amountCents: number, ibanCol: string): Mapped {
  let m: RegExpExecArray | null;
  if ((m = RE.deposit.exec(text))) {
    return {
      desc: DEPOT_DEPOSIT_DESC,
      ...counterparty(amountCents, m[1]!),
      ...(m[2] ? { _remit: m[2] } : {}),
    };
  }
  if ((m = RE.payout.exec(text))) {
    return {
      desc: DEPOT_PAYOUT_DESC,
      ...counterparty(amountCents, IBAN_ONLY.test(ibanCol) ? ibanCol : m[1]!),
      ...(m[2] ? { _remit: m[2] } : {}),
    };
  }
  if ((m = RE.order.exec(text))) {
    return {
      desc: depotOrderDesc(m[2] as DepotOrderSide, m[3]!),
      _remit: `${depotHoldingText(m[4]!, m[5]!)} · Order ${m[1]}`,
      _addl: DEPOT_TRADE_MARKER,
    };
  }
  if ((m = RE.fraction.exec(text))) {
    return {
      desc: depotOrderDesc(m[1] as DepotOrderSide, m[2]!),
      _remit: `${depotHoldingText(m[3]!, m[4]!)} · Bruchstücke`,
      _addl: DEPOT_TRADE_MARKER,
    };
  }
  if ((m = RE.settlement.exec(text))) {
    return {
      desc: depotSettlementDesc(m[1] as DepotOrderSide, m[2]!),
      _remit: depotHoldingText(m[3]!, m[4]!),
      _addl: DEPOT_TRADE_MARKER,
    };
  }
  if ((m = RE.dividend.exec(text))) {
    return {
      desc: depotDividendDesc(m[1]!),
      _remit: depotHoldingText(m[2]!, m[3]!),
    };
  }
  // „Steuerausgleich“ and anything unknown: as the bank wrote it.
  return { desc: text };
}

/**
 * A „storniert“ row of the export, by the id the row had while the bank
 * listed it as „gebucht“ (ADR-0021 decision 7). Not a stored row: the import
 * route looks it up in the month of `date`.
 */
export interface DepotCancellation {
  txId: string;
  date: string;
}

// What the id hashes besides the occurrence (decision 6).
function rowContent(
  date: string,
  valDate: string | null,
  amountCents: number,
  purpose: string,
  ibanCol: string,
): string {
  return [date, valDate ?? "", String(amountCents), purpose, ibanCol].join("\u0000");
}

function depotTxId(content: string, occurrence: number): string {
  const digest = createHash("sha256")
    .update(`${content}\u0000${occurrence}`)
    .digest("hex")
    .slice(0, 24);
  return `depot_${digest}`;
}

/**
 * The contents a „storniert“ row had as „gebucht“: its amount stands in
 * „Betrag storniert“. One export does not show whether the bank writes that
 * amount with the booked row's sign, so both signs are kept; the text and
 * the dates are in the hash too, so the other sign matches no other row. An
 * unreadable amount or Datum gives nothing: such a row was never stored.
 */
function cancelledRowContents(
  f: string[],
  purpose: string,
  ibanCol: string,
): Array<{ content: string; date: string }> {
  const amount = f[3]!.trim();
  const date = isoDate(f[0]!);
  if (!date || !AMOUNT.test(amount)) return [];
  const cents = Math.abs(parseGermanAmountToCents(amount)!);
  const valDate = isoDate(f[1]!);
  return [...new Set([cents, -cents])].map((c) => ({
    content: rowContent(date, valDate, c, purpose, ibanCol),
    date,
  }));
}

/**
 * The ids of the cancelled rows. A booked row's occurrence counts the
 * identical booked rows before it; a cancelled one counts after all booked
 * rows of the same content in this export, because those are still booked.
 * Identical rows are interchangeable, so which of them it names does not
 * matter.
 */
function cancellationsOf(
  cancelled: Array<{ content: string; date: string }>,
  booked: Map<string, number>,
): DepotCancellation[] {
  const next = new Map(booked);
  return cancelled.map(({ content, date }) => {
    const occurrence = next.get(content) ?? 0;
    next.set(content, occurrence + 1);
    return { txId: depotTxId(content, occurrence), date };
  });
}

/**
 * Parse the depot's cash-account export into the same
 * `{ transactions, metas, meta }` a CAMT file gives, so the preview and
 * `POST /api/import/commit` need nothing new.
 *
 * - A „storniert“ row is not imported: it has no Betrag, and the bank books
 *   the payment again as a new row. Its {@link DepotCancellation} names the
 *   id the row had while it was booked, so the route can find that row if an
 *   earlier import stored it (ADR-0021 decision 7).
 * - `txId` is `depot_<hash>` over the row's content plus its occurrence among
 *   identical rows; the export has no booking id.
 * - Purchases, sales and settlements carry {@link DEPOT_TRADE_MARKER} in
 *   `_addl`; deposits and payouts carry the reference account's IBAN as
 *   counterparty.
 */
export function parseDepotCsv(
  text: string,
  rules: ImportRules,
): {
  transactions: Transaction[];
  metas: TxMeta[];
  meta: ParseMeta;
  cancellations: DepotCancellation[];
} {
  const lines = stripBom(text).split(/\r?\n/);
  if (lines[0] !== HEADER_LINE) throw new DepotCsvParseError(UNKNOWN_CSV_FORMAT);

  const transactions: Transaction[] = [];
  const seen = new Map<string, number>();
  const cancelled: Array<{ content: string; date: string }> = [];
  let skippedNoDateCount = 0;

  for (let n = 1; n < lines.length; n++) {
    const line = lines[n]!;
    if (line.trim() === "") continue;
    const f = line.split(";");
    if (f.length < DEPOT_CSV_HEADER.length) {
      throw new DepotCsvParseError(
        `Zeile ${n + 1} der Depot-Datei ist unvollständig — bitte die Kontoumsätze erneut exportieren`,
      );
    }
    // The fields are not quoted, so a `;` typed into a transfer's purpose
    // arrives as extra fields. The five before and the one after are fixed.
    const status = f[4]!.trim();
    const ibanCol = f.at(-1)!.trim();
    const purpose = f.slice(LEAD, -1).join(";").replace(/\s+/g, " ").trim();

    if (status === "storniert") {
      cancelled.push(...cancelledRowContents(f, purpose, ibanCol));
      continue;
    }
    if (status !== "gebucht") {
      throw new DepotCsvParseError(
        `Zeile ${n + 1}: unbekannter Status — Finanzen kennt „gebucht“ und „storniert“`,
      );
    }
    const amount = f[2]!.trim();
    const amountCents = AMOUNT.test(amount) ? parseGermanAmountToCents(amount) : null;
    if (amountCents === null) {
      throw new DepotCsvParseError(
        `Zeile ${n + 1}: Betrag nicht lesbar — bitte die Kontoumsätze erneut exportieren`,
      );
    }
    const date = isoDate(f[0]!);
    if (!date) {
      // Same rule as CAMT (ORGME-CAMT-NODATE): no date, no month to belong to.
      skippedNoDateCount++;
      continue;
    }
    const valDate = isoDate(f[1]!);

    const content = rowContent(date, valDate, amountCents, purpose, ibanCol);
    const occurrence = seen.get(content) ?? 0;
    seen.set(content, occurrence + 1);

    transactions.push({
      txId: depotTxId(content, occurrence),
      date,
      amountCents,
      ...mapPurpose(purpose, amountCents, ibanCol),
      ...(valDate ? { _valDate: valDate } : {}),
      _payMethod: DEPOT_PAY_METHOD,
    });
  }

  // Oldest first, like a CAMT statement. The sort is stable.
  transactions.sort((a, b) => a.date.localeCompare(b.date));
  return {
    cancellations: cancellationsOf(cancelled, seen),
    transactions,
    metas: transactions.map((t) => importMetaFor(t, rules)),
    meta: {
      iban: "",
      bank: "Depot-Verrechnungskonto",
      openBal: null,
      closeBal: null,
      ...(skippedNoDateCount > 0 ? { skippedNoDateCount } : {}),
    },
  };
}
