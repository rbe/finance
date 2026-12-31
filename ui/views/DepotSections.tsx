import { Card } from "@rbe/orgme-ui";
import { fmtCents } from "../../shared/kernel/format.ts";
import {
  fmtQtyMicro,
  type DepotBookedOnlyStats,
  type DepotCashFlowYear,
  type DepotStats,
  type DepotUnassignedRow,
} from "../../shared/ledger/depot.ts";
import { useTexts } from "../language.ts";
import { links } from "../lib/links.ts";
import { DepotBookingsTable } from "./DepotBookingsTable.tsx";
import { DepotFacts } from "./DepotFigures.tsx";
import { TEXTS } from "./DepotSections.texts.ts";

/** The purchase value against the cash that the bookings say was paid. */
export function DepotCosts({ data }: { data: DepotStats }) {
  const t = useTexts(TEXTS);
  const { totals, bookedOnly } = data;
  const boughtNotHeld = bookedOnly.some((b) => b.cashPaidCents > 0);
  return (
    <Card title={t.costs}>
      <DepotFacts
        items={[
          [t.costPerHoldings, fmtCents(totals.costCents)],
          [t.paidPerBookings, fmtCents(totals.cashPaidCents)],
        ]}
      />
      <p className="fin-hint">
        {t.feeNote} {t.sumsDiffer}
        {boughtNotHeld && ` ${t.boughtNotHeld}`}
      </p>
    </Card>
  );
}

type FlowKey = Exclude<keyof DepotCashFlowYear, "year">;

function useFlowColumns(): [FlowKey, string][] {
  const t = useTexts(TEXTS);
  return [
    ["depositsCents", t.deposits],
    ["payoutsCents", t.payouts],
    ["purchasesCents", t.purchases],
    ["salesCents", t.sales],
    ["settlementsCents", t.settlements],
    ["dividendsCents", t.dividends],
    ["taxRefundsCents", t.taxRefunds],
    ["otherCents", t.other],
    ["totalCents", t.sum],
  ];
}

function CashFlowTable({ years }: { years: readonly DepotCashFlowYear[] }) {
  const t = useTexts(TEXTS);
  const columns = useFlowColumns();
  return (
    <div className="ui-scroll">
      <table className="fin-depot-table">
        <caption className="ui-visually-hidden">{t.cashFlowsCaption}</caption>
        <thead>
          <tr>
            <th scope="col">{t.year}</th>
            {columns.map(([key, label]) => (
              <th key={key} scope="col" className="num">
                {label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {years.map((y) => (
            <tr key={y.year}>
              <th scope="row">{y.year}</th>
              {columns.map(([key]) => (
                <td key={key} className="num">
                  {fmtCents(y[key], true)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Cash flows per year, and the balance per bookings with its note. */
export function DepotCashFlows({ data }: { data: DepotStats }) {
  const t = useTexts(TEXTS);
  return (
    <Card title={t.cashFlows}>
      <CashFlowTable years={data.cashFlows} />
      <DepotFacts items={[[t.balance, fmtCents(data.cashBalanceCents)]]} />
      <p className="fin-hint">{t.balanceNote}</p>
    </Card>
  );
}

function BookedOnlyRow({ b }: { b: DepotBookedOnlyStats }) {
  return (
    <tr>
      <th scope="row" className="fin-depot-name">
        <a href={links.security(b.isin)}>{b.name ?? b.isin}</a>
        <span className="fin-depot-sub">{b.isin}</span>
      </th>
      <td className="num">{fmtQtyMicro(b.orderedQtyMicro)}</td>
      <td className="num">{fmtCents(b.cashPaidCents)}</td>
      <td className="num">{fmtCents(b.dividendsCents)}</td>
    </tr>
  );
}

/** Securities that the bookings name and the holdings do not contain. */
export function DepotBookedOnly({ rows }: { rows: readonly DepotBookedOnlyStats[] }) {
  const t = useTexts(TEXTS);
  return (
    <Card title={t.bookedOnly}>
      <div className="ui-scroll">
        <table className="fin-depot-table">
          <caption className="ui-visually-hidden">{t.bookedOnlyCaption}</caption>
          <thead>
            <tr>
              <th scope="col">{t.security}</th>
              {[t.piecesPerBookings, t.paid, t.dividends].map((label) => (
                <th key={label} scope="col" className="num">
                  {label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((b) => (
              <BookedOnlyRow key={b.isin} b={b} />
            ))}
          </tbody>
        </table>
      </div>
      <p className="fin-hint">{t.bookedOnlyHint}</p>
    </Card>
  );
}

/** Rows of securities whose ISIN or quantity cannot be read. */
export function DepotUnassigned({ rows }: { rows: readonly DepotUnassignedRow[] }) {
  const t = useTexts(TEXTS);
  return (
    <Card title={t.unassigned}>
      <p className="fin-hint">{t.unassignedHint}</p>
      <DepotBookingsTable rows={rows} caption={t.unassignedCaption} />
    </Card>
  );
}
