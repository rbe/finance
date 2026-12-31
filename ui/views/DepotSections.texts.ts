import type { DepotBookingKind, DepotReconciliation } from "../../shared/ledger/depot.ts";
import type { Language } from "../language.ts";

const KIND_DE: Record<DepotBookingKind, string> = {
  purchase: "Kauf",
  sale: "Verkauf",
  settlement: "WP-Abrechnung",
  dividend: "Dividende",
  deposit: "Einzahlung",
  payout: "Auszahlung",
  taxRefund: "Steuerausgleich",
  other: "Sonstige",
};

const KIND_EN: Record<DepotBookingKind, string> = {
  purchase: "Purchase",
  sale: "Sale",
  settlement: "Securities settlement",
  dividend: "Dividend",
  deposit: "Deposit",
  payout: "Payout",
  taxRefund: "Tax adjustment",
  other: "Other",
};

const WHY_DE =
  "Die Buchungen erklären den Bestand nicht vollständig, z. B. Depotübertrag, Split oder " +
  "ältere Käufe.";
const WHY_EN =
  "The bookings do not fully explain the holdings, for example after a transfer, a split, or " +
  "older purchases.";

const de = {
  kind: KIND_DE,
  date: "Datum",
  kindColumn: "Art",
  text: "Buchungstext",
  pieces: "Stück",
  amount: "Betrag",
  /** The calm note for a security whose bookings do not explain its position. */
  reconciliation: (r: DepotReconciliation, ordered: string, held: string): string | null => {
    switch (r) {
      case "matches":
        return null;
      case "differs":
        return `Laut Käufen und Verkäufen ${ordered} Stück, im Bestand ${held} Stück. ${WHY_DE}`;
      case "noOrders":
        return `Für dieses Wertpapier gibt es keine Kauf- oder Verkaufsbuchung. ${WHY_DE}`;
      case "bookedOnly":
        return `Dieses Wertpapier ist nicht im Bestand, aber in den Buchungen. ${WHY_DE}`;
    }
  },
  costs: "Kosten",
  costPerHoldings: "Kaufwert laut Bestand",
  paidPerBookings: "Gezahlt laut Buchungen",
  difference: "Differenz",
  feeNote: "Ordergebühren sind im Kaufwert enthalten; die Bank weist sie nicht einzeln aus.",
  sumsDiffer:
    "Die beiden Summen sind nicht gleich, wenn Buchungen fehlen, Wertpapiere verkauft wurden " +
    "oder ohne Kauf ins Depot kamen.",
  boughtNotHeld:
    "„Gezahlt laut Buchungen“ enthält auch Käufe von Wertpapieren, die nicht mehr im Bestand " +
    "sind; für sie gibt es keinen Kaufwert.",
  cashFlows: "Zahlungsflüsse",
  cashFlowsCaption: "Zahlungsflüsse des Depotkontos je Jahr",
  year: "Jahr",
  deposits: "Einzahlungen",
  payouts: "Auszahlungen",
  purchases: "Käufe",
  sales: "Verkäufe",
  settlements: "WP-Abrechnungen",
  dividends: "Dividenden",
  taxRefunds: "Steuerausgleich",
  other: "Sonstige",
  sum: "Summe",
  balance: "Saldo laut Buchungen",
  balanceNote:
    "Aus den importierten Buchungen berechnet, nicht der Kontostand der Bank. Er stimmt nur, " +
    "wenn der Export ab der Kontoeröffnung reicht. Eine später stornierte Buchung bleibt " +
    "darin, bis ein Import sie als storniert erkennt. Eine zwischen zwei Exporten " +
    "umformulierte Buchung zählt doppelt.",
  bookedOnly: "Buchungen ohne Bestand",
  bookedOnlyCaption: "Wertpapiere mit Buchungen, aber ohne Position im Bestand",
  security: "Wertpapier",
  piecesPerBookings: "Stück laut Buchungen",
  paid: "Gezahlt",
  bookedOnlyHint:
    "Die Buchungen zeigen nicht immer einen Verkauf. Ein Depotübertrag oder ein ISIN-Wechsel " +
    "kann der Grund sein.",
  unassigned: "Nicht zugeordnet",
  unassignedHint:
    "Bei diesen Buchungen ist ISIN oder Stückzahl nicht lesbar. Sie zählen in den " +
    "Zahlungsflüssen, aber bei keinem Wertpapier.",
  unassignedCaption: "Nicht zugeordnete Buchungen",
};

export const TEXTS: Record<Language, typeof de> = {
  de,
  en: {
    kind: KIND_EN,
    date: "Date",
    kindColumn: "Type",
    text: "Booking text",
    pieces: "Shares",
    amount: "Amount",
    reconciliation: (r, ordered, held) => {
      switch (r) {
        case "matches":
          return null;
        case "differs":
          return `Purchases and sales give ${ordered} shares, the holdings have ${held} shares. ${WHY_EN}`;
        case "noOrders":
          return `This security has no purchase or sale booking. ${WHY_EN}`;
        case "bookedOnly":
          return `This security is not in the holdings, but in the bookings. ${WHY_EN}`;
      }
    },
    costs: "Costs",
    costPerHoldings: "Purchase value per holdings",
    paidPerBookings: "Paid per bookings",
    difference: "Difference",
    feeNote: "The purchase value includes order fees; the bank does not show them separately.",
    sumsDiffer:
      "The two sums are not equal when bookings are missing, securities were sold, or " +
      "securities came in without a purchase.",
    boughtNotHeld:
      "“Paid per bookings” also contains purchases of securities that you no longer hold; " +
      "they have no purchase value.",
    cashFlows: "Cash flows",
    cashFlowsCaption: "Cash flows of the securities account per year",
    year: "Year",
    deposits: "Deposits",
    payouts: "Payouts",
    purchases: "Purchases",
    sales: "Sales",
    settlements: "Securities settlements",
    dividends: "Dividends",
    taxRefunds: "Tax adjustment",
    other: "Other",
    sum: "Total",
    balance: "Balance per bookings",
    balanceNote:
      "Computed from the imported bookings, not the balance of the bank. It is correct only " +
      "if the export starts when the account was opened. A booking that was cancelled later " +
      "stays in it until an import finds the cancellation. A booking reworded between two " +
      "exports counts twice.",
    bookedOnly: "Bookings without holdings",
    bookedOnlyCaption: "Securities with bookings, but without a position in the holdings",
    security: "Security",
    piecesPerBookings: "Shares per bookings",
    paid: "Paid",
    bookedOnlyHint:
      "The bookings do not always show a sale. A transfer or a change of the ISIN can be the " +
      "reason.",
    unassigned: "Not assigned",
    unassignedHint:
      "The ISIN or the quantity of these bookings cannot be read. They count in the cash " +
      "flows, but for no security.",
    unassignedCaption: "Bookings that are not assigned",
  },
};
