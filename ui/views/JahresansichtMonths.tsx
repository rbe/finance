import { Badge, Card, EmptyState } from "@rbe/orgme-ui";
import { fmtCents } from "../../shared/kernel/format.ts";
import type { JahresMonthRow } from "../../shared/kernel/types.ts";
import { useTexts } from "../language.ts";
import { useMonthNames } from "../lib/monthNames.ts";
import { links } from "../lib/links.ts";
import { TEXTS } from "./Jahresansicht.texts.ts";

function MonthRow({ row }: { row: JahresMonthRow }) {
  const { abbreviation } = useMonthNames();
  return (
    <tr>
      <th scope="row" className="fin-jahr-month">
        {abbreviation(row.month)}
      </th>
      <td className="num fin-num">{fmtCents(row.incomeCents)}</td>
      <td className="num fin-num">{fmtCents(row.expenseCents)}</td>
      <td className={`num fin-num ${row.saldoCents >= 0 ? "fin-ok" : "fin-bad"}`}>
        {fmtCents(row.saldoCents, true)}
      </td>
      <td className="num">
        <Badge>{row.txCount}</Badge>
      </td>
    </tr>
  );
}

function MonthTable({ rows }: { rows: JahresMonthRow[] }) {
  const t = useTexts(TEXTS);
  return (
    <div className="ui-scroll">
      <table aria-label={t.months}>
        <thead>
          <tr>
            <th>{t.month}</th>
            <th className="num">{t.income}</th>
            <th className="num">{t.expenses}</th>
            <th className="num">{t.balance}</th>
            <th className="num">{t.count}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <MonthRow key={row.month} row={row} />
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** The months that the server counts, as it lists them (ADR-0001). */
export function JahresansichtMonths({ year, rows }: { year: number; rows: JahresMonthRow[] }) {
  const t = useTexts(TEXTS);
  return (
    <Card title={t.months}>
      {rows.length > 0 ? (
        <MonthTable rows={rows} />
      ) : (
        <EmptyState>
          {t.noData(year)} <a href={links.import}>{t.toImport}</a>
        </EmptyState>
      )}
    </Card>
  );
}
