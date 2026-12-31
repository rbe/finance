import { createHash } from "node:crypto";
import { DOMParser } from "@xmldom/xmldom";
import type { Element, Document, Node } from "@xmldom/xmldom";
import type { Transaction, TxMeta, BalInfo, ParseMeta } from "../../shared/kernel/types.ts";
import { parseDecimalToCents, centsToDecimalString } from "../../shared/kernel/money.ts";
import type { CatRule } from "../../shared/ledger/categorize.ts";
import type { RecurringRule } from "../../shared/kernel/types.ts";
import { importMetaFor } from "./importMeta.ts";
import { logFailure } from "../core/logFailure.ts";

type XmlNode = Element | Document;

// NUL separator: a field value can never contain it, so joined parts have an
// unambiguous boundary (avoids "a|b" vs "a" + "|b" hash collisions).
const SEP = "\u0000";

// Content-derived fallback txId. Deterministic from entry content + stable
// statement context, so re-parsing the same file reproduces the same id
// (ADR-0013 idempotence). See ADR-0013 for the full derivation rule.
function contentTxId(parts: string[]): string {
  const digest = createHash("sha256").update(parts.join(SEP)).digest("hex");
  return `camt_h_${digest.slice(0, 24)}`;
}

// Get first child element with given tag name; accepts null for chaining
function gf(el: XmlNode | null, tag: string): Element | null {
  if (!el) return null;
  const list = el.getElementsByTagName(tag);
  return list.length > 0 ? list[0] : null;
}

// Get all elements with given tag name as array
function ga(el: XmlNode, tag: string): Element[] {
  return [...el.getElementsByTagName(tag)];
}

// Get text content of first matching tag under el
function xt(el: XmlNode | null, tag: string): string {
  if (!el) return "";
  const found = el.getElementsByTagName(tag);
  return found.length ? (found[0].textContent ?? "").trim() : "";
}

/**
 * `DateAndDateTime2Choice` → a plain `YYYY-MM-DD` key. `<Dt>` wins; `<DtTm>`
 * (used by camt.052 intraday exports) is truncated to its date part.
 */
function dateChoice(el: Element | null): string {
  if (!el) return "";
  return xt(el, "Dt") || xt(el, "DtTm").slice(0, 10);
}

/**
 * BIC of a financial institution. `camt.05x.001.08` — the schema version this
 * parser targets — renamed `<BIC>` to `<BICFI>` (as of `.001.06`), so the new
 * spelling is tried first and `<BIC>` remains as the legacy-export fallback.
 */
function bicOf(agt: Element | null): string {
  return xt(agt, "BICFI") || xt(agt, "BIC");
}

/**
 * A CAMT file the user can do something about, as opposed to a bug in us.
 *
 * The distinction matters at the route: this message is shown to the user, so
 * it is German and carries **no content from the file**. `@xmldom/xmldom`
 * throws its own structural message (`Opening and ending tag mismatch: "x"`),
 * which names elements out of the document — that belongs in the server log,
 * not in a UI string (`/r-privacy`, ADR-0004).
 */
export class CamtParseError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "CamtParseError";
  }
}

export function parseCAMTV8(
  xmlText: string,
  rules: CatRule[],
  recurringRules: RecurringRule[] = [],
): { transactions: Transaction[]; metas: TxMeta[]; meta: ParseMeta } {
  const parser = new DOMParser();
  let doc: Document;
  try {
    // xmldom throws on malformed input rather than producing a `<parsererror>`
    // element — that is a browser-`DOMParser` artefact, and the branch that
    // used to look for one here was dead code which also sliced the offending
    // document's own text into the thrown message.
    doc = parser.parseFromString(xmlText, "application/xml");
  } catch (e) {
    logFailure("[import] XML parse failed", e);
    throw new CamtParseError(
      "Datei ist kein gültiges XML — bitte den Kontoauszug erneut aus dem Online-Banking exportieren",
    );
  }

  const acct = gf(doc, "Acct");
  const iban = xt(acct, "IBAN");
  const bank = xt(acct, "Nm");

  // Account context for the txId (ADR-0013 decision 3). Only the account IBAN
  // goes into the fallback hash, never the statement's `Id` or
  // `ElctrncSeqNb`: a bank numbers each download as its own statement, so two
  // downloads whose date ranges overlap gave the same card payment two ids and
  // the commit stored it twice (ORGME-CAMT-OVERLAP, owner choice A on P-1).
  //
  // Read from the entry's OWN enclosing `<Stmt>` / `<Rpt>`, not the file's
  // first one (ORGME-CAMT-STMT-CONTEXT): a file may carry statements of
  // several accounts, and each entry must use its own account's IBAN.
  const ctxCache = new Map<Element | null, { iban: string }>();
  function stmtOf(ntry: Element): { iban: string } {
    let el: Node | null = ntry.parentNode as Node | null;
    while (
      el &&
      !(el.nodeType === 1 && ["Stmt", "Rpt"].includes((el as Element).localName ?? ""))
    ) {
      el = el.parentNode as Node | null;
    }
    const stmtEl = (el as Element | null) ?? gf(doc, "Stmt") ?? gf(doc, "Rpt");
    const cached = ctxCache.get(stmtEl);
    if (cached) return cached;
    // `gf` searches descendants, so the IBAN is the statement's own `<Acct>`;
    // the file-level `iban` covers a statement that names none.
    const stmtIban = stmtEl ? xt(gf(stmtEl, "Acct"), "IBAN") || iban : iban;
    const out = { iban: stmtIban };
    ctxCache.set(stmtEl, out);
    return out;
  }

  // Occurrence counter for byte-identical entries within ONE file. Two truly
  // distinct entries with identical content (e.g. two €4.50 card payments at the
  // same shop on the same day, no AcctSvcrRef) get distinct ids via their order
  // index. Deterministic across re-parse because entry order in the file is
  // stable, preserving idempotence. Two downloads that both cover that day
  // number the pair 0 and 1 alike, so an overlap stores each once. Known
  // limit of choice A: if one file holds only the second payment of such a
  // pair, it gets index 0 and merges with the first payment from another file.
  const occ = new Map<string, number>();

  // A download that spans several days can hold one `<Stmt>` per day, each
  // with its own OPBD and CLBD. The file's balances are the first opening and
  // the last closing one, so the preview's Anfangssaldo plus the file's rows is
  // its Endsaldo. Keeping the last OPBD showed the last day's opening instead
  // (ORGME-CAMT-MULTI-BALANCE).
  let openBal: BalInfo | null = null;
  let closeBal: BalInfo | null = null;
  for (const b of ga(doc, "Bal")) {
    const cd = xt(b, "Cd");
    // String → integer cents, never `parseFloat(...) * 100` (ADR-0016).
    const amt = parseDecimalToCents(xt(b, "Amt"));
    const dir = xt(b, "CdtDbtInd");
    const valCents = dir === "DBIT" ? -amt : amt;
    const dt = xt(b, "Dt");
    if (cd === "OPBD" && !openBal) openBal = { valCents, dt };
    if (cd === "CLBD") closeBal = { valCents, dt };
  }

  const metas: TxMeta[] = [];
  const transactions: Transaction[] = ga(doc, "Ntry").map((ntry) => {
    // `<Amt>` is a decimal string ("19.99"). Parsed straight to integer cents:
    // `parseFloat("19.99") * 100` is 1998.9999999999998 (ADR-0016).
    const amtRaw = parseDecimalToCents(xt(ntry, "Amt"));
    const dir = xt(ntry, "CdtDbtInd");
    const amountCents = dir === "DBIT" ? -amtRaw : amtRaw;
    // `<BookgDt>` / `<ValDt>` are ISO 20022 `DateAndDateTime2Choice`: EITHER a
    // `<Dt>` (plain date) OR a `<DtTm>` (date-time). camt.052 intraday exports
    // routinely use the `<DtTm>` form, and reading only `<Dt>` yielded an empty
    // `date` — the row still got a txId, reached the client, and grouped under
    // the month `""` (`date.slice(0, 7)`).
    const bdEl = gf(ntry, "BookgDt");
    const vdEl = gf(ntry, "ValDt");
    // Same no-fallback rule as the counterparty fields below: the old
    // `xt(gf(ntry, "ValDt") ?? ntry, "Dt")` took the first `<Dt>` ANYWHERE under
    // the entry when `<ValDt>` was absent — which is `<BookgDt><Dt>` — so
    // `_valDate` silently reported the BOOKING date as a value date the bank
    // never stated. Absent `<ValDt>` now yields "" (field omitted). `<ValDt>` is
    // a `DateAndDateTime2Choice` too, hence `dateChoice`, not a bare `<Dt>` read.
    // This MOVES the fallback txId of entries lacking BOTH `<ValDt>` and
    // `<AcctSvcrRef>` (valDate is hashed — ADR-0013); deliberate under the beta
    // no-backcompat posture, covered by a test.
    const valDate = dateChoice(vdEl);
    const realDate = dateChoice(bdEl) || valDate;

    const txDtls = gf(ntry, "TxDtls");
    const ultCdtr = gf(gf(txDtls, "UltmtCdtr"), "Nm")?.textContent?.trim() ?? "";
    const cdtrNm = gf(gf(txDtls, "Cdtr"), "Nm")?.textContent?.trim() ?? "";
    const dbtrNm = gf(gf(txDtls, "Dbtr"), "Nm")?.textContent?.trim() ?? "";
    // No `?? txDtls` fallback on any of these: a missing `<DbtrAcct>` is the
    // NORMAL case for an outgoing SEPA transfer (the debtor is the account
    // holder), and searching the whole `<TxDtls>` subtree then returned the
    // CREDITOR's IBAN for `_dbtrIban`. That fed `matchTx`, where an explicit
    // IBAN mismatch is fatal (ADR-0014 §2), so a declared rule stopped binding.
    // Same shape for the BICs, and for `<Purp><Cd>` vs `<BkTxCd><Cd>`, which
    // would otherwise read each other's `<Cd>`. An absent parent yields "".
    const cdtrIban = xt(gf(txDtls, "CdtrAcct"), "IBAN");
    const dbtrIban = xt(gf(txDtls, "DbtrAcct"), "IBAN");
    const cdtrBic = bicOf(gf(txDtls, "CdtrAgt"));
    const dbtrBic = bicOf(gf(txDtls, "DbtrAgt"));
    // CAMT permits repeated `<Ustrd>` and German banks split one
    // Verwendungszweck across several of them. Reading only the first dropped
    // the rest — invisible in the UI and never seen by `autoCategory`.
    const remit = txDtls
      ? ga(txDtls, "Ustrd")
          .map((u) => (u.textContent ?? "").trim())
          .filter(Boolean)
          .join(" ")
      : "";
    const e2eId = xt(txDtls, "EndToEndId");
    const addl = xt(ntry, "AddtlNtryInf");
    const mndtId = xt(txDtls, "MndtId");
    const bankRef = xt(ntry, "AcctSvcrRef");
    // ISO 20022 allows `<BkTxCd>` directly under `<Ntry>` as well as under
    // `<TxDtls>`; reading only the latter left `_txCd` empty for such entries.
    // BOTH lookups resolve a `<BkTxCd>` ELEMENT and only then read its own
    // `<Cd>`, so the entry-level branch can never degrade into "first `<Cd>`
    // under `<Ntry>`" — that would pick up `<Sts><Cd>` or `<Purp><Cd>`, which is
    // the neighbouring-`<Cd>` confusion this parser already had to fix once.
    const txCd = xt(gf(txDtls, "BkTxCd") ?? gf(ntry, "BkTxCd"), "Cd");
    const amtEl = ntry.getElementsByTagName("Amt")[0] as Element | undefined;
    const ccy = amtEl?.getAttribute("Ccy") ?? "";
    const purp = xt(gf(txDtls, "Purp"), "Cd");
    const sts = xt(ntry, "Sts");
    // Scoped to `<Strd>`: the old `?? txDtls` fallback read the first `<Ref>`
    // anywhere under `<TxDtls>`, and `<Refs><Prtry><Ref>` (a bank's own
    // proprietary reference) is a real construct there — so entries with no
    // structured remittance reported that internal ref as a creditor reference.
    const remitStrd = xt(gf(txDtls, "Strd"), "Ref");

    const cleanName = (n: string) => (n ? n.replace(/\s{2,}.*/, "").trim() : "");
    const desc =
      amountCents < 0
        ? cleanName(ultCdtr) || cleanName(cdtrNm) || remit.slice(0, 50) || "Ausgabe"
        : cleanName(dbtrNm) || cleanName(cdtrNm) || remit.slice(0, 50) || "Einnahme";

    // txId derivation (ADR-0013 decision 3):
    //  - AcctSvcrRef present → `camt_${IBAN}_${bankRef}`: the reference is
    //    unique per account, not across accounts, so the statement's own IBAN
    //    keeps two accounts' bookings apart (ORGME-CAMT-CROSS-ACCOUNT-REF).
    //    A statement without an IBAN keeps `camt_${bankRef}`.
    //  - Otherwise a content-derived hash over the account IBAN plus the
    //    entry's discriminating fields, including the SIGNED amount (so +50 and
    //    −50 on the same day differ) and an occurrence index for byte-identical
    //    duplicates within the same file. Content-derived, never wall-clock or
    //    random, so re-parsing the same file reproduces the same id.
    let txId: string;
    const stmt = stmtOf(ntry);
    if (bankRef) {
      txId = stmt.iban ? `camt_${stmt.iban}_${bankRef}` : `camt_${bankRef}`;
    } else {
      const content = [
        stmt.iban,
        realDate,
        valDate,
        // Byte-identical to the pre-ADR-0016 `amount.toFixed(2)` on the float
        // euro value: both render the same signed two-decimal string, so
        // moving to cents does NOT change any existing fallback txId.
        centsToDecimalString(amountCents),
        dir,
        desc,
        remit,
        e2eId,
        cdtrIban,
        dbtrIban,
        ccy,
      ];
      const fp = content.join(SEP);
      const n = occ.get(fp) ?? 0;
      occ.set(fp, n + 1);
      txId = contentTxId([...content, String(n)]);
    }
    // Ordered substring match on the raw bank annotation, CASE-INSENSITIVE as
    // ADR-0003 (payment table) declares it. Banks are inconsistent about
    // casing ("GIRO KARTENZAHLUNG" vs "Giro Kartenzahlung"); every committed
    // fixture happened to be all-caps, which hid the upper-case comparison.
    // `toLowerCase()` maps "Ü" → "ü", so the German patterns stay literal.
    const addlLc = addl.toLowerCase();
    let payMethod = "";
    if (addlLc.includes("apple pay")) payMethod = "Apple Pay";
    else if (addlLc.includes("folgelastschrift") || addlLc.includes("erstlastschrift"))
      payMethod = "Lastschrift";
    else if (addlLc.includes("überweisung")) payMethod = "Überweisung";
    else if (addlLc.includes("giro")) payMethod = "Karte";

    const row: Transaction = {
      txId,
      date: realDate,
      desc,
      amountCents,
      _mndtId: mndtId || undefined,
      _bankRef: bankRef || undefined,
      _payMethod: payMethod || undefined,
      _remit: remit || undefined,
      _valDate: valDate || undefined,
      _e2eId: e2eId || undefined,
      _txCd: txCd || undefined,
      _ultCdtr: ultCdtr || undefined,
      _cdtrNm: cdtrNm || undefined,
      _dbtrNm: dbtrNm || undefined,
      _cdtrIban: cdtrIban || undefined,
      _dbtrIban: dbtrIban || undefined,
      _cdtrBic: cdtrBic || undefined,
      _dbtrBic: dbtrBic || undefined,
      _addl: addl || undefined,
      _ccy: ccy && ccy !== "EUR" ? ccy : undefined,
      _purp: purp || undefined,
      _sts: sts && sts !== "BOOK" ? sts : undefined,
      _remitStrd: remitStrd || undefined,
    };
    // The same function the import commit uses, so the preview shows what
    // will be stored: keyword category, recurring-rule binding, logical month.
    metas.push(importMetaFor(row, { catRules: rules, recurringRules }));
    return row;
  });

  /**
   * Drop entries with no usable date (ORGME-CAMT-NODATE).
   *
   * `date` is empty only when the entry carried neither `<BookgDt>` nor
   * `<ValDt>`. Such a row has no month: every grouping in the app derives one
   * with `date.slice(0, 7)`, so it lands under `""` — present in the file on
   * disk, invisible in every view, and silently absent from every total. A
   * dropped row is at least countable.
   *
   * Only the date is grounds for dropping. A zero-amount entry is a legitimate
   * booking (fee reversals, corrections) and keeps its month, so it stays.
   */
  const dated = transactions.filter((t) => t.date);
  const skippedNoDateCount = transactions.length - dated.length;

  /**
   * Drop entries the bank has not booked yet (ORGME-CAMT-PENDING).
   *
   * A `<Sts>PDNG` entry is booked later, often under another `AcctSvcrRef`,
   * so storing it made the next statement add the same payment again and every
   * total counted it twice. It is left out and counted; the booked entry
   * arrives with a later statement. Other statuses are kept as before.
   */
  const booked = dated.filter((t) => t._sts !== "PDNG");
  const skippedPendingCount = dated.length - booked.length;

  // `metas` is built alongside the rows and keyed by `txId`, so dropping rows
  // without pruning it here would leave sidecar entries pointing at
  // transactions the client never receives.
  const keptIds = new Set(booked.map((t) => t.txId));
  const datedMetas = metas.filter((m) => keptIds.has(m.txId));

  return {
    transactions: booked,
    metas: datedMetas,
    meta: {
      iban,
      bank,
      openBal,
      closeBal,
      ...(skippedNoDateCount > 0 ? { skippedNoDateCount } : {}),
      ...(skippedPendingCount > 0 ? { skippedPendingCount } : {}),
    },
  };
}
