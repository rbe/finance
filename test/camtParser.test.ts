// id: ADR-0013
// id: ADR-0003
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { parseCAMTV8 } from "../server/ledger/camtParser.ts";
import { centsToDecimalString } from "../shared/kernel/money.ts";
import type { CatRule } from "../shared/ledger/categorize.ts";
import type { RecurringRule } from "../shared/kernel/types.ts";

const FIXTURES = join(dirname(fileURLToPath(import.meta.url)), "fixtures");
const NO_RULES: CatRule[] = [];

function load(name: string): string {
  return readFileSync(join(FIXTURES, `${name}.xml`), "utf8");
}

function parse(name: string) {
  return parseCAMTV8(load(name), NO_RULES);
}

function txIds(name: string): string[] {
  return parse(name).transactions.map((t) => t.txId);
}

describe("CAMT V8 fallback txId (ADR-0013)", () => {
  it("gives DISTINCT txIds to same-date/same-amount entries lacking AcctSvcrRef across two files (data-loss regression)", () => {
    // Old scheme produced `camt_0_2026-01-15_50` for BOTH files, so the client
    // dedup silently dropped the second, distinct transaction.
    const a = parse("stmt-a").transactions;
    const b = parse("stmt-b").transactions;

    expect(a).toHaveLength(1);
    expect(b).toHaveLength(1);
    // Same discriminators the old scheme used — proving the collision setup.
    expect(a[0].date).toBe(b[0].date);
    expect(a[0].amountCents).toBe(b[0].amountCents);
    // …yet distinct ids now.
    expect(a[0].txId).not.toBe(b[0].txId);
    expect(a[0].txId).toMatch(/^camt_h_/);
    expect(b[0].txId).toMatch(/^camt_h_/);
    // And never the legacy index-based form.
    expect(a[0].txId).not.toMatch(/^camt_\d+_/);
  });

  it("is idempotent: re-parsing the same file yields identical txIds", () => {
    expect(txIds("stmt-a")).toEqual(txIds("stmt-a"));
    expect(txIds("stmt-b")).toEqual(txIds("stmt-b"));
    expect(txIds("dup-within-file")).toEqual(txIds("dup-within-file"));
  });

  it("gives DISTINCT, stable txIds to byte-identical entries within ONE file", () => {
    const first = txIds("dup-within-file");
    expect(first).toHaveLength(2);
    expect(first[0]).not.toBe(first[1]); // per-file occurrence counter
    expect(first.every((id) => id.startsWith("camt_h_"))).toBe(true);
    // Stable across re-parse (order in file is deterministic).
    expect(txIds("dup-within-file")).toEqual(first);
  });

  it("puts the statement's IBAN before the AcctSvcrRef: `camt_${IBAN}_${AcctSvcrRef}`", () => {
    // The reference is unique per account only (ORGME-CAMT-CROSS-ACCOUNT-REF).
    const { transactions } = parse("with-acctsvcrref");
    expect(transactions).toHaveLength(1);
    expect(transactions[0].txId).toBe("camt_DE00100000000000000003_2026011800001234");
  });

  it("keeps `camt_${AcctSvcrRef}` for a statement that names no IBAN", () => {
    const xml = readFileSync(join(FIXTURES, "with-acctsvcrref.xml"), "utf8").replace(
      /<IBAN>DE00100000000000000003<\/IBAN>/g,
      "",
    );
    const { transactions } = parseCAMTV8(xml, []);
    expect(transactions[0].txId).toBe("camt_2026011800001234");
  });

  it("distinguishes credit from debit of the same magnitude and date (signed amount)", () => {
    const { transactions } = parse("credit-debit");
    expect(transactions).toHaveLength(2);
    const [debit, credit] = transactions;
    expect(debit.amountCents).toBe(-3000);
    expect(credit.amountCents).toBe(3000);
    expect(debit.txId).not.toBe(credit.txId); // Math.abs() collision fixed
  });
});

describe("CAMT V8 desc priority (ADR-0003)", () => {
  it("prefers UltmtCdtr over Cdtr for an expense", () => {
    const { transactions } = parse("with-acctsvcrref");
    expect(transactions[0].amountCents).toBeLessThan(0);
    expect(transactions[0].desc).toBe("Ultimate Merchant");
  });
});

describe("CAMT V8 txId stability across the cents migration (ADR-0016)", () => {
  /**
   * Literal pin captured by running the **pre-ADR-0016 float parser** (the
   * version that hashed `amount.toFixed(2)` on a `parseFloat` euro value)
   * against these same fixtures. Converting `Transaction.amount` to integer
   * `amountCents` must not move a single id: `centsToDecimalString(cents)`
   * reproduces `amount.toFixed(2)` byte-for-byte, so the hashed tuple is
   * unchanged and previously imported rows still dedup on re-import.
   *
   * The fallback ids were captured again when the statement `Id` and
   * `ElctrncSeqNb` left the hash (ORGME-CAMT-OVERLAP, P-1 choice A). That was
   * a deliberate clean break (ADR-0013 Consequences): the ledger is imported
   * again. The cents rendering is still what these pins guard.
   */
  const PINNED_TX_IDS: Record<string, string[]> = {
    "credit-debit": ["camt_h_dde7393ef188d59c05739d87", "camt_h_93c43f60f9f75a6503b8cdc8"],
    "dup-within-file": ["camt_h_024b5c23f2b89b076ce3db20", "camt_h_cdeadb382bdb528bedc67cf1"],
    "stmt-a": ["camt_h_3afce4717a10377c0f65f313"],
    "stmt-b": ["camt_h_f903b4abce31b9b04e081acf"],
    // ADR-0013 2.0.0 put the account IBAN into reference ids on purpose.
    "with-acctsvcrref": ["camt_DE00100000000000000003_2026011800001234"],
  };

  it.each(Object.keys(PINNED_TX_IDS))("reproduces the pinned txIds for %s", (fixture) => {
    expect(txIds(fixture)).toEqual(PINNED_TX_IDS[fixture]);
  });

  it("hashes the same amount string the float parser produced", () => {
    // The load-bearing equality, stated directly on the fixture values.
    for (const { transactions } of Object.keys(PINNED_TX_IDS).map(parse)) {
      for (const t of transactions) {
        const legacyEuros = t.amountCents / 100;
        expect(centsToDecimalString(t.amountCents)).toBe(legacyEuros.toFixed(2));
      }
    }
  });
});

describe("CAMT V8 amounts are integer cents (ADR-0016)", () => {
  it("parses <Amt> decimal strings straight to integer cents", () => {
    const { transactions, meta } = parse("stmt-a");
    expect(transactions[0].amountCents).toBe(-5000); // 50.00 DBIT
    expect(Number.isInteger(transactions[0].amountCents)).toBe(true);
    // Balances too.
    expect(meta.openBal?.valCents).toBe(100_000); // 1000.00
    expect(meta.closeBal?.valCents).toBe(95_000); // 950.00
  });

  it("leaves no non-integer amount anywhere in any fixture", () => {
    for (const name of [
      "credit-debit",
      "dup-within-file",
      "stmt-a",
      "stmt-b",
      "with-acctsvcrref",
    ]) {
      for (const t of parse(name).transactions) {
        expect(Number.isInteger(t.amountCents)).toBe(true);
      }
    }
  });
});

// ── Inline one-off statements ────────────────────────────────────────────────
//
// The five `test/fixtures/*.xml` files above pin the historical txId contract
// and must stay byte-stable, so the cases below build their own statements
// inline instead of growing that fixture set. Same schema, same statement
// identity fields (`Stmt/Id` + `ElctrncSeqNb` + account IBAN) the fallback
// txId hashes over (ADR-0013).
function stmt(entries: string, id = "STMT-INLINE"): string {
  return `<?xml version="1.0" encoding="UTF-8"?>
<Document xmlns="urn:iso:std:iso:20022:tech:xsd:camt.053.001.08">
  <BkToCstmrStmt>
    <GrpHdr><MsgId>MSG-${id}</MsgId><CreDtTm>2026-06-01T09:00:00</CreDtTm></GrpHdr>
    <Stmt>
      <Id>${id}</Id>
      <ElctrncSeqNb>1</ElctrncSeqNb>
      <Acct>
        <Id><IBAN>DE00100000000000000099</IBAN></Id>
        <Ownr><Nm>Muster Bank</Nm></Ownr>
      </Acct>
      ${entries}
    </Stmt>
  </BkToCstmrStmt>
</Document>`;
}

/** Parse a single-entry inline statement and return its row + sidecar meta. */
function one(entry: string, rules: CatRule[] = NO_RULES, recurring: RecurringRule[] = []) {
  const { transactions, metas } = parseCAMTV8(stmt(entry), rules, recurring);
  expect(transactions).toHaveLength(1);
  return { tx: transactions[0], meta: metas[0] };
}

/** One `<Ntry>` with the boilerplate filled in; `body` supplies the variable part. */
function entry(body: string): string {
  return `<Ntry>
        <Amt Ccy="EUR">99.00</Amt>
        <CdtDbtInd>DBIT</CdtDbtInd>
        <Sts><Cd>BOOK</Cd></Sts>
        <BookgDt><Dt>2026-05-06</Dt></BookgDt>
        <ValDt><Dt>2026-05-06</Dt></ValDt>
        <AcctSvcrRef>REF-INLINE-1</AcctSvcrRef>
        ${body}
      </Ntry>`;
}

describe("CAMT fallback txId ignores the statement id (ORGME-CAMT-OVERLAP)", () => {
  // A bank numbers each download as its own statement. An entry without
  // AcctSvcrRef must get the same id in every download that contains it.
  const card = `<Ntry>
        <Amt Ccy="EUR">41.20</Amt>
        <CdtDbtInd>DBIT</CdtDbtInd>
        <Sts><Cd>BOOK</Cd></Sts>
        <BookgDt><Dt>2026-05-12</Dt></BookgDt>
        <ValDt><Dt>2026-05-12</Dt></ValDt>
        <NtryDtls><TxDtls>
          <RltdPties><Cdtr><Pty><Nm>Supermarkt Muster</Nm></Pty></Cdtr></RltdPties>
        </TxDtls></NtryDtls>
        <AddtlNtryInf>GIRO KARTENZAHLUNG</AddtlNtryInf>
      </Ntry>`;
  const idIn = (xml: string) => parseCAMTV8(xml, NO_RULES).transactions[0].txId;

  it("gives one entry the same id in two statements of one account", () => {
    const a = idIn(stmt(card, "DOWNLOAD-1"));
    const b = idIn(
      stmt(card, "DOWNLOAD-2").replace(
        "<ElctrncSeqNb>1</ElctrncSeqNb>",
        "<ElctrncSeqNb>7</ElctrncSeqNb>",
      ),
    );
    expect(a).toMatch(/^camt_h_/);
    expect(b).toBe(a);
  });

  it("still gives the same entry different ids on two accounts", () => {
    const a = idIn(stmt(card, "DOWNLOAD-1"));
    const b = idIn(
      stmt(card, "DOWNLOAD-1").replace("DE00100000000000000099", "DE00100000000000000098"),
    );
    expect(b).not.toBe(a);
  });
});

describe("CAMT booking date is a DateAndDateTime2Choice", () => {
  // camt.052 intraday exports routinely carry <DtTm> instead of <Dt>. Reading
  // only <Dt> yielded date "" — the row still got a txId and reached the
  // client, and `date.slice(0, 7)` grouped it under the month "".
  it("accepts <BookgDt><DtTm> and keeps the day part", () => {
    const { tx } = one(
      `<Ntry>
        <Amt Ccy="EUR">12.34</Amt>
        <CdtDbtInd>DBIT</CdtDbtInd>
        <Sts><Cd>BOOK</Cd></Sts>
        <BookgDt><DtTm>2026-05-04T14:22:31</DtTm></BookgDt>
        <ValDt><Dt>2026-05-05</Dt></ValDt>
        <AcctSvcrRef>REF-DTTM-1</AcctSvcrRef>
      </Ntry>`,
    );
    expect(tx.date).toBe("2026-05-04");
    expect(tx.date.slice(0, 7)).toBe("2026-05"); // month grouping survives
  });

  it("prefers <Dt> when an entry carries both forms", () => {
    const { tx } = one(
      `<Ntry>
        <Amt Ccy="EUR">12.34</Amt>
        <CdtDbtInd>DBIT</CdtDbtInd>
        <BookgDt><Dt>2026-05-04</Dt><DtTm>2026-05-04T14:22:31</DtTm></BookgDt>
        <ValDt><Dt>2026-05-05</Dt></ValDt>
        <AcctSvcrRef>REF-DTTM-2</AcctSvcrRef>
      </Ntry>`,
    );
    expect(tx.date).toBe("2026-05-04");
  });

  it("reads <ValDt><DtTm> for _valDate too", () => {
    const { tx } = one(
      `<Ntry>
        <Amt Ccy="EUR">12.34</Amt>
        <CdtDbtInd>DBIT</CdtDbtInd>
        <BookgDt><DtTm>2026-05-04T23:59:00</DtTm></BookgDt>
        <ValDt><DtTm>2026-05-05T00:00:00</DtTm></ValDt>
        <AcctSvcrRef>REF-DTTM-3</AcctSvcrRef>
      </Ntry>`,
    );
    expect(tx.date).toBe("2026-05-04");
    expect(tx._valDate).toBe("2026-05-05");
  });

  it("falls back to the value date when <BookgDt> is missing entirely", () => {
    const { tx } = one(
      `<Ntry>
        <Amt Ccy="EUR">12.34</Amt>
        <CdtDbtInd>DBIT</CdtDbtInd>
        <ValDt><Dt>2026-05-07</Dt></ValDt>
        <AcctSvcrRef>REF-DTTM-4</AcctSvcrRef>
      </Ntry>`,
    );
    expect(tx.date).toBe("2026-05-07");
  });
});

describe("CAMT counterparty fields never inherit the other party's value", () => {
  // A missing <DbtrAcct> is the NORMAL case for an outgoing SEPA transfer: the
  // debtor is the account holder. The old `?? txDtls` fallback made the lookup
  // grab the first matching tag anywhere under <TxDtls>, so _dbtrIban silently
  // became the CREDITOR's IBAN.
  const OUTGOING_SEPA = entry(`<NtryDtls><TxDtls>
          <RltdPties>
            <Cdtr><Pty><Nm>Vermieter GmbH</Nm></Pty></Cdtr>
            <CdtrAcct><Id><IBAN>DE99500105170000000099</IBAN></Id></CdtrAcct>
          </RltdPties>
          <RltdAgts>
            <CdtrAgt><FinInstnId><BIC>MARKDEF1100</BIC></FinInstnId></CdtrAgt>
          </RltdAgts>
          <BkTxCd><Prtry><Cd>NTRF</Cd></Prtry></BkTxCd>
          <RmtInf><Ustrd>Miete Mai</Ustrd></RmtInf>
        </TxDtls></NtryDtls>`);

  it("leaves _dbtrIban empty when the entry has only <CdtrAcct>", () => {
    const { tx } = one(OUTGOING_SEPA);
    expect(tx._cdtrIban).toBe("DE99500105170000000099");
    expect(tx._dbtrIban).toBeUndefined();
  });

  it("leaves _dbtrBic empty when the entry has only <CdtrAgt>", () => {
    const { tx } = one(OUTGOING_SEPA);
    expect(tx._cdtrBic).toBe("MARKDEF1100");
    expect(tx._dbtrBic).toBeUndefined();
  });

  it("does not read <BkTxCd><Cd> as the purpose code", () => {
    const { tx } = one(OUTGOING_SEPA);
    expect(tx._txCd).toBe("NTRF");
    expect(tx._purp).toBeUndefined();
  });

  it("does not read <Purp><Cd> as the bank transaction code", () => {
    const { tx } = one(
      entry(`<NtryDtls><TxDtls>
          <RltdPties><Cdtr><Pty><Nm>Vermieter GmbH</Nm></Pty></Cdtr></RltdPties>
          <Purp><Cd>RENT</Cd></Purp>
        </TxDtls></NtryDtls>`),
    );
    expect(tx._purp).toBe("RENT");
    expect(tx._txCd).toBeUndefined();
  });

  it("mirrors the leak for an incoming entry that carries only <DbtrAcct>", () => {
    const { tx } = one(
      `<Ntry>
        <Amt Ccy="EUR">250.00</Amt>
        <CdtDbtInd>CRDT</CdtDbtInd>
        <BookgDt><Dt>2026-05-06</Dt></BookgDt>
        <ValDt><Dt>2026-05-06</Dt></ValDt>
        <AcctSvcrRef>REF-INBOUND-1</AcctSvcrRef>
        <NtryDtls><TxDtls>
          <RltdPties>
            <Dbtr><Pty><Nm>Zahler AG</Nm></Pty></Dbtr>
            <DbtrAcct><Id><IBAN>DE12500105170000000012</IBAN></Id></DbtrAcct>
          </RltdPties>
          <RltdAgts>
            <DbtrAgt><FinInstnId><BICFI>GENODEF1XXX</BICFI></FinInstnId></DbtrAgt>
          </RltdAgts>
        </TxDtls></NtryDtls>
      </Ntry>`,
    );
    expect(tx._dbtrIban).toBe("DE12500105170000000012");
    expect(tx._cdtrIban).toBeUndefined();
    expect(tx._dbtrBic).toBe("GENODEF1XXX");
    expect(tx._cdtrBic).toBeUndefined();
  });

  it("does not let a leaked IBAN veto a recurring-rule match (ADR-0014 §2: IBAN mismatch is fatal)", () => {
    // Salary: the statement names only the OWN account under <CdtrAcct>; there
    // is no <DbtrAcct>. With the leak, _dbtrIban became the own IBAN, which is
    // not the payer IBAN the rule declares → `scoreRuleMatch` returned 0 and
    // the declared salary rule silently stopped binding.
    const RULE: RecurringRule = {
      id: "rule_salary",
      label: "Gehalt",
      direction: "income",
      defaultCat: "income",
      match: {
        counterpartyIban: "DE12500105170000000012",
        counterpartyName: "Arbeitgeber",
        expectedAmountCents: 250_000,
        amountTolerancePct: 5,
        dateTolerance: 5,
      },
      schedule: { kind: "monthly", dayOfMonth: 28 },
      active: true,
      startMonth: "2026-01",
      logicalMonthPolicy: "calendar",
      deduplicateStats: false,
      projectFuture: false,
    };

    const { meta } = one(
      `<Ntry>
        <Amt Ccy="EUR">2500.00</Amt>
        <CdtDbtInd>CRDT</CdtDbtInd>
        <BookgDt><Dt>2026-05-28</Dt></BookgDt>
        <ValDt><Dt>2026-05-28</Dt></ValDt>
        <AcctSvcrRef>REF-SALARY-1</AcctSvcrRef>
        <NtryDtls><TxDtls>
          <RltdPties>
            <Dbtr><Pty><Nm>Arbeitgeber AG</Nm></Pty></Dbtr>
            <CdtrAcct><Id><IBAN>DE00100000000000000099</IBAN></Id></CdtrAcct>
          </RltdPties>
        </TxDtls></NtryDtls>
      </Ntry>`,
      NO_RULES,
      [RULE],
    );

    expect(meta.seriesId).toBe("rule_salary");
  });
});

describe("CAMT BIC tag is <BICFI> in camt.05x.001.08", () => {
  const withAgt = (agt: string) =>
    one(
      entry(`<NtryDtls><TxDtls>
          <RltdPties><Cdtr><Pty><Nm>Vermieter GmbH</Nm></Pty></Cdtr></RltdPties>
          <RltdAgts><CdtrAgt><FinInstnId>${agt}</FinInstnId></CdtrAgt></RltdAgts>
        </TxDtls></NtryDtls>`),
    ).tx;

  it("reads <BICFI> (the V8 spelling this parser targets)", () => {
    expect(withAgt("<BICFI>GENODEF1XXX</BICFI>")._cdtrBic).toBe("GENODEF1XXX");
  });

  it("still reads legacy <BIC> (pre-.001.06 exports)", () => {
    expect(withAgt("<BIC>MARKDEF1100</BIC>")._cdtrBic).toBe("MARKDEF1100");
  });

  it("prefers <BICFI> when a file carries both", () => {
    expect(withAgt("<BICFI>GENODEF1XXX</BICFI><BIC>MARKDEF1100</BIC>")._cdtrBic).toBe(
      "GENODEF1XXX",
    );
  });
});

describe("CAMT remittance joins every <Ustrd>", () => {
  const MULTI = entry(`<NtryDtls><TxDtls>
          <RltdPties><Cdtr><Pty><Nm>Stadtwerke</Nm></Pty></Cdtr></RltdPties>
          <RmtInf>
            <Ustrd>Rechnung 2026-0815</Ustrd>
            <Ustrd>Abschlag Strom Mai</Ustrd>
          </RmtInf>
        </TxDtls></NtryDtls>`);

  it("concatenates repeated <Ustrd> children with a space", () => {
    // German banks split one Verwendungszweck across several <Ustrd>; reading
    // only the first dropped the rest silently.
    expect(one(MULTI).tx._remit).toBe("Rechnung 2026-0815 Abschlag Strom Mai");
  });

  it("feeds the full text to autoCategory (a rule matching line 2 now fires)", () => {
    const rules: CatRule[] = [{ cat: "utilities", kw: ["abschlag strom"] }];
    expect(one(MULTI, rules).meta.catOverride).toBe("utilities");
  });

  it("leaves a single-<Ustrd> entry byte-identical", () => {
    const { tx } = one(
      entry(`<NtryDtls><TxDtls>
          <RltdPties><Cdtr><Pty><Nm>Stadtwerke</Nm></Pty></Cdtr></RltdPties>
          <RmtInf><Ustrd>Abschlag Strom Mai</Ustrd></RmtInf>
        </TxDtls></NtryDtls>`),
    );
    expect(tx._remit).toBe("Abschlag Strom Mai");
  });
});

describe("CAMT payment-method detection is case-insensitive", () => {
  // ADR-0003 (payment table) declares the table as "substring on `_addl`,
  // case-insensitive". Every committed fixture is all-caps, which hid the fact
  // that the chain compared against upper-case literals.
  const payMethodFor = (addl: string) =>
    one(entry(`<AddtlNtryInf>${addl}</AddtlNtryInf>`)).tx._payMethod;

  it.each([
    ["GIRO KARTENZAHLUNG", "Karte"],
    ["Giro Kartenzahlung", "Karte"],
    ["giro kartenzahlung", "Karte"],
    ["APPLE PAY", "Apple Pay"],
    ["Apple Pay/Kartenzahlung", "Apple Pay"],
    ["FOLGELASTSCHRIFT", "Lastschrift"],
    ["Folgelastschrift", "Lastschrift"],
    ["Erstlastschrift", "Lastschrift"],
    ["ÜBERWEISUNG", "Überweisung"],
    ["Überweisung", "Überweisung"],
    ["SEPA-Überweisung an Dritte", "Überweisung"],
  ])("maps %s to %s", (addl, expected) => {
    expect(payMethodFor(addl)).toBe(expected);
  });

  it("still returns undefined when nothing matches", () => {
    expect(payMethodFor("Entgeltabrechnung siehe Anlage")).toBeUndefined();
  });
});

describe("CAMT behaviour pins", () => {
  // `_valDate` is stored whenever `<ValDt>` is present, including when it
  // equals `date` — it is one of the fields hashed into the fallback `txId`
  // (ADR-0013), so suppressing the equal case would move ids. The mapping
  // table used to claim "only if different from `date`"; it was corrected to
  // match the parser rather than the other way round.
  it("stores _valDate even when it equals date", () => {
    const { tx } = one(
      entry(`<NtryDtls><TxDtls>
          <RltdPties><Cdtr><Pty><Nm>Vermieter GmbH</Nm></Pty></Cdtr></RltdPties>
        </TxDtls></NtryDtls>`),
    );
    expect(tx.date).toBe("2026-05-06");
    expect(tx._valDate).toBe("2026-05-06"); // identical, still stored
  });

  // ADR-0003 decision 3 describes ONE ordered chain (`_ultCdtr` → `_cdtrNm` →
  // `_remit` → fallback). The income branch actually reads `_dbtrNm` first and
  // never consults `_ultCdtr`. Naming the PAYER for incoming money is the
  // sensible behaviour; the ADR wording is what is incomplete.
  const incoming = (parties: string) =>
    one(
      `<Ntry>
        <Amt Ccy="EUR">250.00</Amt>
        <CdtDbtInd>CRDT</CdtDbtInd>
        <BookgDt><Dt>2026-05-06</Dt></BookgDt>
        <ValDt><Dt>2026-05-06</Dt></ValDt>
        <AcctSvcrRef>REF-DESC-${parties.length}</AcctSvcrRef>
        <NtryDtls><TxDtls>
          <RltdPties>${parties}</RltdPties>
          <RmtInf><Ustrd>Erstattung Januar</Ustrd></RmtInf>
        </TxDtls></NtryDtls>
      </Ntry>`,
    ).tx;

  it("names the payer (_dbtrNm) for income, ignoring _ultCdtr entirely", () => {
    const tx = incoming(
      `<UltmtCdtr><Nm>Ultimate Payee</Nm></UltmtCdtr>
        <Dbtr><Pty><Nm>Zahler AG</Nm></Pty></Dbtr>
        <Cdtr><Pty><Nm>Kontoinhaber</Nm></Pty></Cdtr>`,
    );
    expect(tx.amountCents).toBeGreaterThan(0);
    expect(tx._ultCdtr).toBe("Ultimate Payee"); // present …
    expect(tx.desc).toBe("Zahler AG"); // … but not used
  });

  it("falls back to _cdtrNm, then remittance, for income without a payer name", () => {
    expect(incoming(`<Cdtr><Pty><Nm>Kontoinhaber</Nm></Pty></Cdtr>`).desc).toBe("Kontoinhaber");
    expect(incoming(``).desc).toBe("Erstattung Januar");
  });
});

describe("CAMT <BkTxCd> may sit directly under <Ntry>", () => {
  // ISO 20022 allows <BkTxCd> at entry level as well as inside <TxDtls>.
  // Reading it only under <TxDtls> left _txCd empty for such entries. The
  // entry-level fallback must stay scoped to a <BkTxCd> ELEMENT: the <Ntry>
  // subtree also holds <Sts><Cd>BOOK</Cd> and, deeper, <Purp><Cd>, and reading
  // "the first <Cd> under <Ntry>" is exactly the bug that made _txCd report a
  // neighbouring code in the first place.
  const ENTRY_LEVEL = entry(
    `<BkTxCd><Domn><Cd>PMNT</Cd><Fmly><Cd>ICDT</Cd></Fmly></Domn></BkTxCd>
        <NtryDtls><TxDtls>
          <RltdPties><Cdtr><Pty><Nm>Vermieter GmbH</Nm></Pty></Cdtr></RltdPties>
          <Purp><Cd>RENT</Cd></Purp>
        </TxDtls></NtryDtls>`,
  );

  it("reads <BkTxCd><Cd> from the entry level when <TxDtls> carries none", () => {
    const { tx } = one(ENTRY_LEVEL);
    expect(tx._txCd).toBe("PMNT");
    expect(tx._txCd).not.toBe("BOOK"); // <Sts><Cd> precedes <BkTxCd> in <Ntry>
    expect(tx._txCd).not.toBe("RENT"); // <Purp><Cd> sits under <TxDtls>
    expect(tx._purp).toBe("RENT"); // …and is still read as the purpose code
  });

  it("prefers the <TxDtls> <BkTxCd> when an entry carries both", () => {
    const { tx } = one(
      entry(
        `<BkTxCd><Domn><Cd>PMNT</Cd></Domn></BkTxCd>
        <NtryDtls><TxDtls>
          <BkTxCd><Prtry><Cd>NTRF</Cd></Prtry></BkTxCd>
        </TxDtls></NtryDtls>`,
      ),
    );
    expect(tx._txCd).toBe("NTRF");
  });

  it("leaves _txCd undefined when no <BkTxCd> exists at either level", () => {
    const { tx } = one(
      entry(`<NtryDtls><TxDtls>
          <RltdPties><Cdtr><Pty><Nm>Vermieter GmbH</Nm></Pty></Cdtr></RltdPties>
        </TxDtls></NtryDtls>`),
    );
    expect(tx._txCd).toBeUndefined();
  });
});

describe("CAMT value date is never inferred from the booking date", () => {
  // `xt(gf(ntry, "ValDt") ?? ntry, "Dt")` fell back to the first <Dt> anywhere
  // under the entry — which is <BookgDt><Dt> — so an entry without <ValDt>
  // reported a value date the bank never stated.
  const cardEntry = (valDt: string) => `<Ntry>
        <Amt Ccy="EUR">17.50</Amt>
        <CdtDbtInd>DBIT</CdtDbtInd>
        <Sts><Cd>BOOK</Cd></Sts>
        <BookgDt><Dt>2026-05-06</Dt></BookgDt>
        ${valDt}
        <NtryDtls><TxDtls>
          <RltdPties><Cdtr><Pty><Nm>Shop Delta</Nm></Pty></Cdtr></RltdPties>
          <RmtInf><Ustrd>Kartenzahlung Shop Delta</Ustrd></RmtInf>
        </TxDtls></NtryDtls>
      </Ntry>`;

  it("leaves _valDate undefined when <ValDt> is absent", () => {
    const { tx } = one(cardEntry(""));
    expect(tx.date).toBe("2026-05-06"); // booking date still read
    expect(tx._valDate).toBeUndefined(); // …but not copied into _valDate
  });

  it("MOVES the fallback txId for entries that also lack <AcctSvcrRef> (ADR-0013)", () => {
    // Documented consequence, not an accident: `valDate` is one of the hashed
    // fields. Two entries in the same statement — one stating <ValDt> equal to
    // the booking date, one omitting it — used to hash an identical tuple and
    // collide on one fallback id. They are distinct records and now differ.
    const withVal = parseCAMTV8(
      stmt(cardEntry("<ValDt><Dt>2026-05-06</Dt></ValDt>"), "STMT-VALDT"),
      NO_RULES,
    ).transactions[0];
    const without = parseCAMTV8(stmt(cardEntry(""), "STMT-VALDT"), NO_RULES).transactions[0];

    expect(withVal.txId).toMatch(/^camt_h_/);
    expect(without.txId).toMatch(/^camt_h_/);
    expect(withVal._valDate).toBe("2026-05-06");
    expect(without._valDate).toBeUndefined();
    expect(without.txId).not.toBe(withVal.txId);
  });
});

describe("CAMT structured remittance is read only from <Strd>", () => {
  // `xt(gf(txDtls, "Strd") ?? txDtls, "Ref")` fell back to the first <Ref>
  // anywhere under <TxDtls>. `<Refs><Prtry><Ref>` is a real CAMT construct (a
  // bank's own proprietary reference), so entries with no structured
  // remittance reported that internal ref as the creditor reference.
  const PRTRY_REF = `<Refs>
            <EndToEndId>NOTPROVIDED</EndToEndId>
            <Prtry><Tp>ABWA</Tp><Ref>ABWEICHENDER-AUFTRAGGEBER</Ref></Prtry>
          </Refs>`;

  it("leaves _remitStrd undefined when <RmtInf> has no <Strd>", () => {
    const { tx } = one(
      entry(`<NtryDtls><TxDtls>
          ${PRTRY_REF}
          <RltdPties><Cdtr><Pty><Nm>Stadtwerke</Nm></Pty></Cdtr></RltdPties>
          <RmtInf><Ustrd>Abschlag Strom Mai</Ustrd></RmtInf>
        </TxDtls></NtryDtls>`),
    );
    expect(tx._remit).toBe("Abschlag Strom Mai");
    expect(tx._e2eId).toBe("NOTPROVIDED"); // <Refs> itself still read
    expect(tx._remitStrd).toBeUndefined();
  });

  it("still reads <Strd><CdtrRefInf><Ref>, not a neighbouring <Ref>", () => {
    const { tx } = one(
      entry(`<NtryDtls><TxDtls>
          ${PRTRY_REF}
          <RltdPties><Cdtr><Pty><Nm>Stadtwerke</Nm></Pty></Cdtr></RltdPties>
          <RmtInf><Strd><CdtrRefInf><Ref>RF18539007547034</Ref></CdtrRefInf></Strd></RmtInf>
        </TxDtls></NtryDtls>`),
    );
    expect(tx._remitStrd).toBe("RF18539007547034");
  });
});

describe("entries with no usable date are dropped (ORGME-CAMT-NODATE)", () => {
  /** An `<Ntry>` with neither `<BookgDt>` nor `<ValDt>`. */
  const undated = (ref: string, amount = "99.00") => `<Ntry>
        <Amt Ccy="EUR">${amount}</Amt>
        <CdtDbtInd>DBIT</CdtDbtInd>
        <Sts><Cd>BOOK</Cd></Sts>
        <AcctSvcrRef>${ref}</AcctSvcrRef>
        <NtryDtls><TxDtls>
          <RltdPties><Cdtr><Pty><Nm>Ohne Datum GmbH</Nm></Pty></Cdtr></RltdPties>
        </TxDtls></NtryDtls>
      </Ntry>`;

  it("drops the undated row and keeps the dated ones", () => {
    // Before the fix these reached the client with `date: ""`, and every
    // grouping derives a month via `date.slice(0, 7)` — so the row sat under
    // the month "", invisible in every view and absent from every total.
    const { transactions } = parseCAMTV8(
      stmt(entry("") + undated("REF-NODATE-1"), "STMT-NODATE"),
      NO_RULES,
    );

    expect(transactions).toHaveLength(1);
    expect(transactions[0].date).toBe("2026-05-06");
    expect(transactions.every((t) => t.date !== "")).toBe(true);
  });

  it("reports how many it dropped, so the drop is stated rather than silent", () => {
    const { meta } = parseCAMTV8(
      stmt(entry("") + undated("REF-NODATE-1") + undated("REF-NODATE-2"), "STMT-NODATE-2"),
      NO_RULES,
    );
    expect(meta.skippedNoDateCount).toBe(2);
  });

  it("leaves the count absent when every entry has a date", () => {
    const { meta } = parseCAMTV8(stmt(entry(""), "STMT-ALL-DATED"), NO_RULES);
    expect(meta.skippedNoDateCount).toBeUndefined();
  });

  it("prunes the dropped rows' sidecar metas, leaving none orphaned", () => {
    // `metas` is built alongside the rows and keyed by txId. Filtering the
    // transactions without pruning it would hand the client sidecar entries
    // pointing at rows it never received.
    const { transactions, metas } = parseCAMTV8(
      stmt(entry("") + undated("REF-NODATE-1"), "STMT-NODATE-3"),
      // A rule so the undated row would otherwise get a `catOverride` meta.
      [{ cat: "shopping", kw: ["ohne datum"] }],
    );

    const txIds = new Set(transactions.map((t) => t.txId));
    for (const m of metas) expect(txIds.has(m.txId)).toBe(true);
  });

  it("keeps a zero-amount entry — only the date is grounds for dropping", () => {
    // The dormant guard that inspired this also dropped `amountCents === 0`.
    // A zero booking (fee reversal, correction) still has a month and is a
    // real entry, so it stays.
    const { transactions } = parseCAMTV8(
      stmt(
        entry("").replace('<Amt Ccy="EUR">99.00</Amt>', '<Amt Ccy="EUR">0.00</Amt>'),
        "STMT-ZERO",
      ),
      NO_RULES,
    );
    expect(transactions).toHaveLength(1);
    // `=== 0` rather than `toBe(0)`: a DBIT of 0.00 negates to **negative
    // zero**, and `Object.is(-0, 0)` is false. It is a curiosity, not a defect
    // — `JSON.stringify(-0)` is `"0"`, so nothing reaches disk or the wire as
    // -0. Left as is deliberately: `centsToDecimalString(amountCents)` feeds
    // the fallback txId hash (ADR-0013), so normalising the sign here would
    // move ids for zero-amount entries that lack an <AcctSvcrRef>.
    expect(transactions[0].amountCents === 0).toBe(true);
  });
});

describe("CAMT metas say who set the category (ORGME-CAT-PROVENANCE)", () => {
  const SALARY_ENTRY = `<Ntry>
        <Amt Ccy="EUR">2500.00</Amt>
        <CdtDbtInd>CRDT</CdtDbtInd>
        <BookgDt><Dt>2026-05-28</Dt></BookgDt>
        <ValDt><Dt>2026-05-28</Dt></ValDt>
        <AcctSvcrRef>REF-SALARY-SRC</AcctSvcrRef>
        <NtryDtls><TxDtls>
          <RltdPties>
            <Dbtr><Pty><Nm>Arbeitgeber AG</Nm></Pty></Dbtr>
            <DbtrAcct><Id><IBAN>DE12500105170000000012</IBAN></Id></DbtrAcct>
          </RltdPties>
        </TxDtls></NtryDtls>
      </Ntry>`;
  const KEYWORDS: CatRule[] = [{ cat: "gehalt_kw", kw: ["arbeitgeber"] }];

  it("marks the keyword result automatic", () => {
    const { meta } = one(SALARY_ENTRY, KEYWORDS);
    expect(meta).toMatchObject({ catOverride: "gehalt_kw", catSource: "auto" });
  });

  it("marks a matching Dauerauftrag's category as the rule's, over the keyword result", () => {
    const RULE: RecurringRule = {
      id: "rule_salary_src",
      label: "Gehalt",
      direction: "income",
      defaultCat: "income",
      match: {
        counterpartyIban: "DE12500105170000000012",
        counterpartyName: "Arbeitgeber",
        expectedAmountCents: 250_000,
        amountTolerancePct: 5,
        dateTolerance: 5,
      },
      schedule: { kind: "monthly", dayOfMonth: 28 },
      active: true,
      startMonth: "2026-01",
      logicalMonthPolicy: "calendar",
      deduplicateStats: false,
      projectFuture: false,
    };

    const { meta } = one(SALARY_ENTRY, KEYWORDS, [RULE]);

    expect(meta).toMatchObject({
      seriesId: "rule_salary_src",
      catOverride: "income",
      catSource: "rule",
    });
  });
});

describe("each entry hashes its own statement's context (ORGME-CAMT-STMT-CONTEXT)", () => {
  /** stmt-a.xml with stmt-b.xml's `<Stmt>` appended: one file, two statements. */
  function twoStatements(): string {
    const b = load("stmt-b");
    const stmtB = b.slice(b.indexOf("<Stmt>"), b.indexOf("</Stmt>") + 7);
    return load("stmt-a").replace("</Stmt>", `</Stmt>\n${stmtB}`);
  }

  it("gives an entry the same fallback txId in a one- and a two-statement file", () => {
    // Before the fix every entry hashed the FIRST <Stmt>'s Id and sequence
    // number, so stmt-b's entry got another id inside the combined file, and
    // importing that file after stmt-b.xml stored the same booking twice.
    const combined = parseCAMTV8(twoStatements(), NO_RULES).transactions;
    expect(combined).toHaveLength(2);
    expect(combined[0].txId).toBe(txIds("stmt-a")[0]);
    expect(combined[1].txId).toBe(txIds("stmt-b")[0]);
  });
});

describe("pending entries are not imported (ORGME-CAMT-PENDING)", () => {
  /** An entry the bank has not booked yet, under its own reference. */
  const pending = (ref: string) =>
    entry("").replace("<Cd>BOOK</Cd>", "<Cd>PDNG</Cd>").replace("REF-INLINE-1", ref);

  it("drops <Sts>PDNG entries and keeps booked ones", () => {
    // Before the fix a pending entry was stored and counted like a booked one;
    // when the bank later booked it under another reference, the payment
    // counted twice.
    const { transactions, metas, meta } = parseCAMTV8(
      stmt(entry("") + pending("REF-PDNG-1") + pending("REF-PDNG-2"), "STMT-PDNG"),
      [{ cat: "shopping", kw: ["muster"] }],
    );
    const id = "camt_DE00100000000000000099_REF-INLINE-1";
    expect(transactions.map((t) => t.txId)).toEqual([id]);
    expect(metas.every((m) => m.txId === id)).toBe(true);
    expect(meta.skippedPendingCount).toBe(2);
  });

  it("leaves the count absent when nothing is pending", () => {
    const { meta } = parseCAMTV8(stmt(entry(""), "STMT-NO-PDNG"), NO_RULES);
    expect(meta.skippedPendingCount).toBeUndefined();
  });

  it("also reads the pre-V8 plain-text status", () => {
    const { transactions } = parseCAMTV8(
      stmt(entry("").replace("<Sts><Cd>BOOK</Cd></Sts>", "<Sts>PDNG</Sts>"), "STMT-PDNG-TXT"),
      NO_RULES,
    );
    expect(transactions).toHaveLength(0);
  });
});
