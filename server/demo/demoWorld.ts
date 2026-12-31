/**
 * The invented accounts and invoices of the demo data. Every module
 * uses the same ones, and so do the demo data of the other programs: the
 * kitchen of Alex Muster, built by Tom Berger.
 * Nothing here belongs to a real person or a real bank account.
 */

const demoId = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

/** Ids for records that are not people or topics in OrgMe, one range for each module. */
export const demoRecordId = (range: number, n: number) => demoId(range * 1000 + n);

/** The checking account of Alex. The bank code belongs to no bank. */
export const DEMO_IBAN = "DE00500000000000000001";

/** The invoice of the carpenter, which also is a mail in rbe/emailtodisk. */
export const DEMO_INVOICE = {
  number: "TB-117",
  payee: "Tischlerei Berger",
  iban: "DE00500000000000000117",
  totalCents: 238_000,
  depositCents: 95_200,
} as const;

/** Two invoices of Alex as a photographer, which rbe/erechnung holds. The second is overdue. */
export const DEMO_OWN_INVOICES = {
  paid: { number: "1010001", totalCents: 53_300 },
  overdue: "1010002",
} as const;
