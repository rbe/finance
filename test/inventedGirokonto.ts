/**
 * An invented Girokonto, one camt.052 report for each booking day, in the
 * layout of a German bank export. Nothing here comes from a real account.
 * Most amounts repeat one digit, so that a reader sees that they are invented.
 */

export const ACCOUNT = "DE00500000000000000001";
export const OWN_SAVINGS = "DE00500000000000000011";
export const OWN_CARD = "DE00500000000000000012";

interface Booking {
  /** The amount as the bank writes it. A minus is money that leaves the account. */
  amount: string;
  /** The booking text of the bank. */
  kind: string;
  /** The other side. The bank names none for a fee or a security. */
  party?: string;
  iban?: string;
  /** The shop behind a payment service. */
  ultimateCreditor?: string;
  /** Each item is one `<Ustrd>`. */
  purpose: string[];
  mandate?: string;
  purposeCode?: string;
  /** The value date, if it is not the booking day. */
  valueDate?: string;
}

interface DayReport {
  day: string;
  /** The balances that the bank states, worked out by hand. */
  opening: string;
  closing: string;
  bookings: Booking[];
}

const SUPERMARKET: Booking = {
  amount: "-22.22",
  kind: "DIGITALE KARTE (APPLE PAY)",
  party: "Supermarkt Muster",
  iban: "DE00500000000000100001",
  purpose: ["Supermarkt Muster//Musterstadt/DE"],
};

export const DAY_REPORTS: DayReport[] = [
  {
    day: "2026-03-02",
    opening: "1000.00",
    closing: "44.45",
    bookings: [
      {
        amount: "-800.00",
        kind: "DAUERAUFTRAG",
        party: "Wohnbau Muster eG",
        iban: "DE00500000000000100002",
        purpose: ["Miete"],
      },
      {
        amount: "-111.11",
        kind: "DAUERAUFTRAG",
        party: "Max Mustermann",
        iban: OWN_SAVINGS,
        purpose: ["Sparen"],
        purposeCode: "RINP",
      },
      {
        amount: "-44.44",
        kind: "FOLGELASTSCHRIFT",
        party: "Stadtwerke Musterstadt",
        iban: "DE00500000000000100003",
        purpose: ["Abschlag Strom", "Kunde 0000"],
        mandate: "MANDAT-0001",
      },
    ],
  },
  {
    day: "2026-03-03",
    opening: "44.45",
    closing: "2266.67",
    bookings: [
      {
        amount: "2222.22",
        kind: "LOHN  GEHALT",
        party: "Muster GmbH",
        iban: "DE00500000000000100004",
        purpose: ["Gehalt"],
        purposeCode: "SALA",
      },
    ],
  },
  {
    day: "2026-03-05",
    opening: "2266.67",
    closing: "2218.90",
    bookings: [
      // The same purchase twice on one day is two bookings.
      SUPERMARKET,
      SUPERMARKET,
      {
        amount: "-3.33",
        kind: "KARTENZAHLUNG",
        party: "Baeckerei Korn",
        iban: "DE00500000000000100005",
        purpose: ["Baeckerei Korn//Musterstadt/DE"],
      },
    ],
  },
  {
    day: "2026-03-09",
    opening: "2218.90",
    closing: "1952.23",
    bookings: [
      {
        amount: "333.33",
        kind: "GUTSCHRIFT ÜBERWEISUNG",
        party: "MAX MUSTERMANN",
        iban: OWN_SAVINGS,
        purpose: ["Vom Tagesgeld"],
      },
      {
        amount: "-600.00",
        kind: "ONLINE-ÜBERWEISUNG",
        party: "Erika Beispiel",
        iban: "DE00500000000000100006",
        purpose: ["Kaution"],
      },
    ],
  },
  {
    day: "2026-03-12",
    opening: "1952.23",
    closing: "1896.68",
    bookings: [
      {
        amount: "-55.55",
        kind: "FOLGELASTSCHRIFT",
        party: "Zahlungsdienst Muster",
        iban: "DE00500000000000100007",
        ultimateCreditor: "Buchladen Beispiel",
        purpose: ["Bestellung 0000"],
        mandate: "MANDAT-0002",
      },
    ],
  },
  {
    day: "2026-03-17",
    opening: "1896.68",
    closing: "1596.68",
    bookings: [
      { amount: "-250.00", kind: "WERTPAPIERE", purpose: ["Kauf MUSTER WELT ETF"] },
      {
        amount: "-50.00",
        kind: "BARGELDAUSZAHLUNG",
        party: "Musterbank",
        iban: "DE00500000000000100008",
        purpose: ["Geldautomat Musterstadt"],
      },
    ],
  },
  {
    day: "2026-03-31",
    opening: "1596.68",
    closing: "1603.35",
    bookings: [
      { amount: "-4.44", kind: "ENTGELTABSCHLUSS", purpose: ["Entgelt Kontofuehrung"] },
      {
        amount: "-66.66",
        kind: "EIGENE KREDITKARTENABRECHNUNG",
        party: "Max Mustermann",
        iban: OWN_CARD,
        purpose: ["Kreditkarte Maerz"],
      },
      {
        amount: "77.77",
        kind: "ECHTZEIT-ÜBERWEISUNG",
        party: "Erika Beispiel",
        iban: "DE00500000000000100006",
        purpose: ["Konzertkarte"],
      },
    ],
  },
  {
    day: "2026-04-01",
    opening: "1603.35",
    closing: "803.35",
    bookings: [
      {
        amount: "-800.00",
        kind: "DAUERAUFTRAG",
        party: "Wohnbau Muster eG",
        iban: "DE00500000000000100002",
        purpose: ["Miete"],
        valueDate: "2026-03-31",
      },
    ],
  },
];

function amountXml(amount: string): string {
  const direction = amount.startsWith("-") ? "DBIT" : "CRDT";
  return `<Amt Ccy="EUR">${amount.replace("-", "")}</Amt><CdtDbtInd>${direction}</CdtDbtInd>`;
}

const balanceXml = (code: string, amount: string, day: string) =>
  `<Bal><Tp><CdOrPrtry><Cd>${code}</Cd></CdOrPrtry></Tp>${amountXml(amount)}<Dt><Dt>${day}</Dt></Dt></Bal>`;

const accountXml = (role: string, iban: string) =>
  `<${role}Acct><Id><IBAN>${iban}</IBAN></Id></${role}Acct>`;

const partyXml = (role: string, name: string) => `<${role}><Pty><Nm>${name}</Nm></Pty></${role}>`;

function partiesXml({ amount, party, iban, ultimateCreditor }: Booking): string {
  const [holder, other] = amount.startsWith("-") ? ["Dbtr", "Cdtr"] : ["Cdtr", "Dbtr"];
  return [
    partyXml(holder!, "Max Mustermann"),
    accountXml(holder!, ACCOUNT),
    party ? partyXml(other!, party) : "",
    iban ? accountXml(other!, iban) : "",
    ultimateCreditor ? partyXml("UltmtCdtr", ultimateCreditor) : "",
  ].join("");
}

/** The bank's own `<Ref>` and the empty `<BkTxCd/>` are quirks of the export. */
function entryXml(booking: Booking, day: string, reference: string): string {
  const { amount, kind, purpose, mandate, purposeCode, valueDate } = booking;
  return [
    `<Ntry>${amountXml(amount)}<Sts><Cd>BOOK</Cd></Sts>`,
    `<BookgDt><Dt>${day}</Dt></BookgDt><ValDt><Dt>${valueDate ?? day}</Dt></ValDt>`,
    `<AcctSvcrRef>${reference}</AcctSvcrRef><BkTxCd/><NtryDtls><TxDtls><Refs>`,
    mandate ? `<MndtId>${mandate}</MndtId>` : "",
    `<Prtry><Tp>FI-UMSATZ-ID</Tp><Ref>BANK-${reference}</Ref></Prtry></Refs>`,
    `<RltdPties>${partiesXml(booking)}</RltdPties>`,
    purposeCode ? `<Purp><Cd>${purposeCode}</Cd></Purp>` : "",
    `<RmtInf>${purpose.map((line) => `<Ustrd>${line}</Ustrd>`).join("")}</RmtInf>`,
    `</TxDtls></NtryDtls><AddtlNtryInf>${kind}</AddtlNtryInf></Ntry>`,
  ].join("");
}

/** The file that the bank exports for one day. */
export function dayReportXml({ day, opening, closing, bookings }: DayReport): string {
  const entries = bookings.map((b, i) => entryXml(b, day, `INVENTED-${day}-${i + 1}`));
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<Document xmlns="urn:iso:std:iso:20022:tech:xsd:camt.052.001.08"><BkToCstmrAcctRpt><Rpt>',
    `<Id>INVENTED-${day}</Id>`,
    `<Acct><Id><IBAN>${ACCOUNT}</IBAN></Id><Ccy>EUR</Ccy><Svcr><FinInstnId><Nm>Musterbank</Nm></FinInstnId></Svcr></Acct>`,
    balanceXml("OPBD", opening, day),
    balanceXml("CLBD", closing, day),
    ...entries,
    "</Rpt></BkToCstmrAcctRpt></Document>",
  ].join("\n");
}
