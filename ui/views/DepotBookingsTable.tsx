import { fmtCents, fmtDate } from "../../shared/kernel/format.ts";
import {
  fmtQtyMicro,
  type DepotBookingRow,
  type DepotUnassignedRow,
} from "../../shared/ledger/depot.ts";
import { useTexts } from "../language.ts";
import { signClass } from "./DepotFigures.tsx";
import { TEXTS } from "./DepotSections.texts.ts";

interface DepotBookingsTableProps {
  rows: readonly (DepotBookingRow | DepotUnassignedRow)[];
  caption: string;
}

/** Rows of the securities account, oldest first. */
export function DepotBookingsTable({ rows, caption }: DepotBookingsTableProps) {
  const t = useTexts(TEXTS);
  const withDesc = rows.some((r) => "desc" in r);
  return (
    <div className="ui-scroll">
      <table className="fin-depot-table">
        <caption className="ui-visually-hidden">{caption}</caption>
        <thead>
          <tr>
            <th scope="col">{t.date}</th>
            <th scope="col">{t.kindColumn}</th>
            {withDesc && <th scope="col">{t.text}</th>}
            <th scope="col" className="num">
              {t.pieces}
            </th>
            <th scope="col" className="num">
              {t.amount}
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.txId}>
              <td>{fmtDate(r.date)}</td>
              <td>{t.kind[r.kind]}</td>
              {withDesc && <td>{"desc" in r ? r.desc : ""}</td>}
              <td className="num">{r.qtyMicro === null ? "–" : fmtQtyMicro(r.qtyMicro)}</td>
              <td className={signClass(r.amountCents)}>{fmtCents(r.amountCents, true)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
