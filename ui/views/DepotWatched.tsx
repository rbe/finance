import { Card } from "@rbe/orgme-ui";
import { Fragment } from "react";
import { fmtPct, fmtPriceE4, type DepotWatchedStats } from "../../shared/ledger/depot.ts";
import { useTexts } from "../language.ts";
import { links } from "../lib/links.ts";
import { TEXTS } from "./Depot.texts.ts";
import { useRowEditor, watchedPriceOrigin } from "./DepotData.ts";
import { signClass } from "./DepotFigures.tsx";
import { DepotPriceCell } from "./DepotPriceCell.tsx";
import { DepotPriceForm, watchedPriceTarget } from "./DepotPriceForm.tsx";

interface WatchedRowProps {
  w: DepotWatchedStats;
  editing: boolean;
  onEdit: (button: HTMLButtonElement) => void;
}

function WatchedRow({ w, editing, onEdit }: WatchedRowProps) {
  const t = useTexts(TEXTS);
  return (
    <tr>
      <th scope="row" className="fin-depot-name">
        <a href={links.security(w.isin)}>{w.name}</a>
        <span className="fin-depot-sub">
          {w.isin} · {w.kind}
          {w.held && ` · ${t.held}`}
        </span>
      </th>
      <td className="num">{w.refPriceE4 === null ? "–" : fmtPriceE4(w.refPriceE4)}</td>
      <DepotPriceCell
        name={w.name}
        priceE4={w.priceE4}
        priceDate={w.priceDate}
        origin={watchedPriceOrigin(w)}
        editing={editing}
        onEdit={w.held ? undefined : onEdit}
      />
      <td className={signClass(w.changePct)}>{w.changePct === null ? "–" : fmtPct(w.changePct)}</td>
    </tr>
  );
}

function WatchedHead() {
  const t = useTexts(TEXTS);
  return (
    <thead>
      <tr>
        <th scope="col">{t.security}</th>
        {[t.refPrice, t.price, t.change].map((label) => (
          <th key={label} scope="col" className="num">
            {label}
          </th>
        ))}
      </tr>
    </thead>
  );
}

interface DepotWatchedProps {
  rows: readonly DepotWatchedStats[];
  asOf: string;
}

export function DepotWatched({ rows, asOf }: DepotWatchedProps) {
  const t = useTexts(TEXTS);
  const { editingIsin, openForm, toggle, close } = useRowEditor();
  return (
    <Card title={t.watched(asOf)}>
      <div className="ui-scroll">
        <table className="fin-depot-table">
          <caption className="ui-visually-hidden">{t.watchedCaption}</caption>
          <WatchedHead />
          <tbody>
            {rows.map((w) => (
              <Fragment key={w.isin}>
                <WatchedRow
                  w={w}
                  editing={editingIsin === w.isin}
                  onEdit={(button) => void toggle(w.isin, button)}
                />
                {editingIsin === w.isin && (
                  <tr>
                    <td colSpan={4}>
                      <DepotPriceForm
                        target={watchedPriceTarget(w)}
                        saveRef={openForm}
                        onDone={close}
                      />
                    </td>
                  </tr>
                )}
              </Fragment>
            ))}
          </tbody>
        </table>
      </div>
      <p className="fin-hint">{t.watchedHint}</p>
    </Card>
  );
}
