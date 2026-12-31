import { createHash } from "node:crypto";
import type { Transaction, TxMeta, ParseMeta } from "../../shared/kernel/types.ts";
import { parseGermanAmountToCents } from "../../shared/kernel/money.ts";
import { importMetaFor, type ImportRules } from "./importMeta.ts";

// Credit-card statement CSV (ADR-0020): the one export format of the owner's
// card, `umsatz-<card>-YYYYMMDD.csv`. Windows-1252, `;`-separated, every field
// quoted, decimal comma, dates `dd.mm.yy`. Nothing else is accepted: a CSV
// without this exact header is refused rather than guessed at.

/** The header the export starts with, field by field. */
export const CARD_CSV_HEADER = [
  "Umsatz getätigt von",
  "Belegdatum",
  "Buchungsdatum",
  "Originalbetrag",
  "Originalwährung",
  "Umrechnungskurs",
  "Buchungsbetrag",
  "Buchungswährung",
  "Transaktionsbeschreibung",
  "Transaktionsbeschreibung Zusatz",
  "Buchungsreferenz",
  "Gebührenschlüssel",
  "Länderkennzeichen",
  "BAR-Entgelt+Buchungsreferenz",
  "AEE+Buchungsreferenz",
  "Abrechnungskennzeichen",
] as const;

const COL = Object.fromEntries(CARD_CSV_HEADER.map((h, i) => [h, i])) as {
  [K in (typeof CARD_CSV_HEADER)[number]]: number;
};

/**
 * The marker a bill row carries in `_addl`. The Girokonto's side of the same
 * payment says „EIGENE KREDITKARTENABRECHNUNG“, so one keyword in a neutral
 * category (ADR-0019) catches both sides and every purchase counts once.
 */
export const CARD_BILL_MARKER = "KREDITKARTENABRECHNUNG";

export class CardCsvParseError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "CardCsvParseError";
  }
}

/** The answer to a CSV that is neither the card's nor the depot's export. */
export const UNKNOWN_CSV_FORMAT =
  "Unbekanntes CSV-Format — importiert werden CAMT-Dateien (.xml), der Kreditkarten-Export (umsatz-….csv) und die Depot-Kontoumsätze (….csv)";

/** UTF-8 when the bytes are valid UTF-8, else Windows-1252 (the bank's). */
export function decodeCardCsv(bytes: Uint8Array): string {
  let text: string;
  try {
    text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    text = new TextDecoder("windows-1252").decode(bytes);
  }
  return text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
}

/** True when the text starts with the card export's header line. */
export function isCardCsv(text: string): boolean {
  const first = text.split(/\r?\n/, 1)[0] ?? "";
  const fields = splitCsvLine(first);
  return (
    fields !== null &&
    fields.length === CARD_CSV_HEADER.length &&
    fields.every((f, i) => f === CARD_CSV_HEADER[i])
  );
}

// One line of `;`-separated fields, each optionally in double quotes with `""`
// as an escaped quote. The export puts no line breaks inside fields, so a
// record is one line. `null` for an unterminated quote.
function splitCsvLine(line: string): string[] | null {
  const out: string[] = [];
  let i = 0;
  for (;;) {
    let field = "";
    if (line[i] === '"') {
      i++;
      for (;;) {
        if (i >= line.length) return null;
        if (line[i] === '"') {
          if (line[i + 1] === '"') {
            field += '"';
            i += 2;
            continue;
          }
          i++;
          break;
        }
        field += line[i++];
      }
      // Anything between the closing quote and the separator is malformed.
      if (i < line.length && line[i] !== ";") return null;
    } else {
      const end = line.indexOf(";", i);
      field = end === -1 ? line.slice(i) : line.slice(i, end);
      i = end === -1 ? line.length : end;
    }
    out.push(field);
    if (i >= line.length) return out;
    i++; // the `;`
  }
}

// `dd.mm.yy` → `20yy-mm-dd`. The export has two-digit years only.
function isoDate(s: string): string | null {
  const m = /^(\d{2})\.(\d{2})\.(\d{2})$/.exec(s.trim());
  if (!m) return null;
  const [, d, mo, y] = m;
  const iso = `20${y}-${mo}-${d}`;
  const t = new Date(`${iso}T00:00:00Z`);
  return Number.isNaN(t.getTime()) || t.toISOString().slice(0, 10) !== iso ? null : iso;
}

const germanDate = (iso: string) => `${iso.slice(8, 10)}.${iso.slice(5, 7)}.${iso.slice(0, 4)}`;

/**
 * Parse the card export into the same `{ transactions, metas, meta }` a CAMT
 * file gives, so the preview and `POST /api/import/commit` need nothing new.
 *
 * - `date` is the Buchungsdatum: the bill on the Girokonto collects exactly
 *   the rows booked since the previous bill.
 * - `txId` is `card_<last 4 digits>_<hash>` over the row's content plus its
 *   occurrence among identical rows. The export's Buchungsreferenz counts
 *   0, 1, 2 … from the oldest row of the file, so it is not used.
 * - A positive „Lastschrift“ row is the bill paid from the Girokonto:
 *   `desc` „Kreditkartenabrechnung“, `_addl` {@link CARD_BILL_MARKER}.
 */
export function parseCardCsv(
  text: string,
  rules: ImportRules,
): { transactions: Transaction[]; metas: TxMeta[]; meta: ParseMeta } {
  const lines = text.split(/\r?\n/);
  if (!isCardCsv(lines[0] ?? "")) throw new CardCsvParseError(UNKNOWN_CSV_FORMAT);

  const transactions: Transaction[] = [];
  const seen = new Map<string, number>();
  let last4 = "";
  let skippedNoDateCount = 0;

  for (let n = 1; n < lines.length; n++) {
    const line = lines[n]!;
    if (line.trim() === "") continue;
    const f = splitCsvLine(line);
    if (!f || f.length !== CARD_CSV_HEADER.length) {
      throw new CardCsvParseError(
        `Zeile ${n + 1} der Kreditkarten-Datei ist unvollständig — bitte die Umsätze erneut exportieren`,
      );
    }
    const card = f[COL["Umsatz getätigt von"]]!;
    const digits = card.replace(/\D/g, "");
    if (!last4 && digits.length >= 4) last4 = digits.slice(-4);

    const ccy = f[COL["Buchungswährung"]]!.trim() || "EUR";
    if (ccy !== "EUR") {
      throw new CardCsvParseError(
        `Zeile ${n + 1}: Buchungswährung ist nicht EUR — solche Umsätze kann Finanzen nicht importieren`,
      );
    }
    const amountCents = parseGermanAmountToCents(f[COL.Buchungsbetrag]!);
    if (amountCents === null) {
      throw new CardCsvParseError(
        `Zeile ${n + 1}: Betrag nicht lesbar — bitte die Umsätze erneut exportieren`,
      );
    }
    const booked = isoDate(f[COL.Buchungsdatum]!);
    const receipt = isoDate(f[COL.Belegdatum]!);
    const date = booked ?? receipt;
    if (!date) {
      // Same rule as CAMT (ORGME-CAMT-NODATE): no date, no month to belong to.
      skippedNoDateCount++;
      continue;
    }

    const rawDesc = f[COL.Transaktionsbeschreibung]!.trim();
    const extra = f[COL["Transaktionsbeschreibung Zusatz"]]!.trim();
    const origAmt = f[COL.Originalbetrag]!.trim();
    const origCcy = f[COL["Originalwährung"]]!.trim();
    const rate = f[COL.Umrechnungskurs]!.trim();
    const isBill = amountCents > 0 && rawDesc.toLowerCase() === "lastschrift";

    const remit = [
      extra,
      receipt && receipt !== date ? `Belegdatum ${germanDate(receipt)}` : "",
      origCcy && origCcy !== "EUR" ? `${origAmt} ${origCcy}, Kurs ${rate}` : "",
    ]
      .filter(Boolean)
      .join(" · ");

    const content = [
      receipt ?? "",
      date,
      String(amountCents),
      rawDesc,
      extra,
      origAmt,
      origCcy,
    ].join("\u0000");
    const occurrence = seen.get(content) ?? 0;
    seen.set(content, occurrence + 1);
    const digest = createHash("sha256")
      .update(`${content}\u0000${occurrence}`)
      .digest("hex")
      .slice(0, 24);

    const tx: Transaction = {
      txId: `card_${last4 || "0000"}_${digest}`,
      date,
      desc: isBill ? "Kreditkartenabrechnung" : rawDesc,
      amountCents,
      _payMethod: "Kreditkarte",
    };
    if (remit) tx._remit = remit;
    if (isBill) tx._addl = CARD_BILL_MARKER;
    transactions.push(tx);
  }

  // Oldest first, like a CAMT statement; the export lists newest first.
  transactions.sort((a, b) => a.date.localeCompare(b.date));
  return {
    transactions,
    metas: transactions.map((t) => importMetaFor(t, rules)),
    meta: {
      iban: "",
      bank: last4 ? `Kreditkarte •••• ${last4}` : "Kreditkarte",
      openBal: null,
      closeBal: null,
      ...(skippedNoDateCount > 0 ? { skippedNoDateCount } : {}),
    },
  };
}
