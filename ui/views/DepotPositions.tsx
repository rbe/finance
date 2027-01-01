import { Card } from "@rbe/orgme-ui";
import { Fragment } from "react";
import { fmtCents } from "../../shared/kernel/format.ts";
import {
  fmtPct,
  fmtPriceE4,
  fmtQtyMicro,
  type DepotPositionStats,
  type DepotTotals,
} from "../../shared/ledger/depot.ts";
import { useTexts } from "../language.ts";
import { links } from "../lib/links.ts";
import { TEXTS } from "./Depot.texts.ts";
import { useRowEditor } from "./DepotData.ts";
import { signClass } from "./DepotFigures.tsx";
import { DepotPriceCell } from "./DepotPriceCell.tsx";
import { DepotPriceForm, positionPriceTarget } from "./DepotPriceForm.tsx";

function GainCell({ cents, pct }: { cents: number; pct: number | null }) {
  return (
    <td className={signClass(cents)}>
      <span>{fmtCents(cents, true)}</span>
      <span className="fin-depot-sub">{pct === null ? "–" : fmtPct(pct)}</span>
    </td>
  );
}

interface PositionRowProps {
  p: DepotPositionStats;
  editing: boolean;
  onEdit: (button: HTMLButtonElement) => void;
}

function PositionRow({ p, editing, onEdit }: PositionRowProps) {
  return (
    <tr>
      <th scope="row" className="fin-depot-name">
        <a href={links.security(p.isin)}>{p.name}</a>
        <span className="fin-depot-sub">
          {p.isin} · {p.kind}
        </span>
      </th>
      <td className="num">{fmtQtyMicro(p.qtyMicro)}</td>
      <td className="num">{fmtCents(p.costCents)}</td>
      <td className="num">{p.avgPriceE4 === null ? "–" : fmtPriceE4(p.avgPriceE4)}</td>
      <DepotPriceCell
        name={p.name}
        priceE4={p.priceE4}
        priceDate={p.priceDate}
        origin={p.priceSource === "manual" ? "manual" : "holdings"}
        editing={editing}
        onEdit={onEdit}
      />
      <td className="num">{fmtCents(p.valueCents)}</td>
      <GainCell cents={p.gainCents} pct={p.gainPct} />
      <td className="num">{fmtCents(p.dividendsCents)}</td>
    </tr>
  );
}

function PositionsHead() {
  const t = useTexts(TEXTS);
  const figures = [t.quantity, t.cost, t.avgPrice, t.price, t.value, t.gain, t.dividends];
  return (
    <thead>
      <tr>
        <th scope="col">{t.security}</th>
        {figures.map((label) => (
          <th key={label} scope="col" className="num">
            {label}
          </th>
        ))}
      </tr>
    </thead>
  );
}

function TotalsRow({ totals }: { totals: DepotTotals }) {
  const t = useTexts(TEXTS);
  return (
    <tfoot>
      <tr>
        <th scope="row">{t.sum}</th>
        <td />
        <td className="num">{fmtCents(totals.costCents)}</td>
        <td />
        <td className="num">
          {totals.oldestPriceDate && (
            <span className="fin-depot-sub">{t.oldestPrice(totals.oldestPriceDate)}</span>
          )}
        </td>
        <td className="num">{fmtCents(totals.valueCents)}</td>
        <GainCell cents={totals.gainCents} pct={totals.gainPct} />
        <td className="num">{fmtCents(totals.dividendsCents)}</td>
      </tr>
    </tfoot>
  );
}

interface DepotPositionsProps {
  positions: readonly DepotPositionStats[];
  totals: DepotTotals;
}

export function DepotPositions({ positions, totals }: DepotPositionsProps) {
  const t = useTexts(TEXTS);
  const { editingIsin, openForm, toggle, close } = useRowEditor();
  return (
    <>
      <Card>
        <div className="ui-scroll">
          <table className="fin-depot-table">
            <caption className="ui-visually-hidden">{t.positions}</caption>
            <PositionsHead />
            <tbody>
              {positions.map((p) => (
                <Fragment key={p.isin}>
                  <PositionRow
                    p={p}
                    editing={editingIsin === p.isin}
                    onEdit={(button) => void toggle(p.isin, button)}
                  />
                  {editingIsin === p.isin && (
                    <tr>
                      <td colSpan={8}>
                        <DepotPriceForm
                          target={positionPriceTarget(p)}
                          saveRef={openForm}
                          onDone={close}
                        />
                      </td>
                    </tr>
                  )}
                </Fragment>
              ))}
            </tbody>
            <TotalsRow totals={totals} />
          </table>
        </div>
      </Card>
      <p className="fin-hint">{t.valueHint}</p>
    </>
  );
}
