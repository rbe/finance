import { Card } from "@rbe/orgme-ui";
import { fmtCents } from "../../shared/kernel/format.ts";
import {
  fmtPct,
  fmtPriceE4,
  fmtQtyMicro,
  type DepotBookedOnlyStats,
  type DepotPositionStats,
  type DepotWatchedStats,
  type DepotYearCents,
} from "../../shared/ledger/depot.ts";
import { useTexts } from "../language.ts";
import { TEXTS as PAGE_TEXTS } from "./Depot.texts.ts";
import { watchedPriceOrigin } from "./DepotData.ts";
import { TEXTS } from "./DepotDetail.texts.ts";
import { DepotFacts } from "./DepotFigures.tsx";
import { TEXTS as SECTION_TEXTS } from "./DepotSections.texts.ts";

export function DividendsByYear({ years }: { years: readonly DepotYearCents[] }) {
  const t = useTexts(TEXTS);
  if (years.length === 0) return null;
  return (
    <Card title={t.dividendsByYear}>
      <DepotFacts items={years.map((y) => [y.year, fmtCents(y.cents)])} />
      <p className="fin-hint">{t.dividendsNote}</p>
    </Card>
  );
}

/** A figure with the text that says more about it. */
function Figure({ value, more }: { value: string; more: string }) {
  return (
    <>
      {value} <span className="fin-hint">{more}</span>
    </>
  );
}

export function PositionFacts({ p }: { p: DepotPositionStats }) {
  const t = useTexts(TEXTS);
  const { priceSource } = useTexts(PAGE_TEXTS);
  const origin = p.priceSource === "manual" ? "manual" : "holdings";
  const gainPct = p.gainPct === null ? "–" : fmtPct(p.gainPct);
  return (
    <Card>
      <DepotFacts
        items={[
          [t.quantity, fmtQtyMicro(p.qtyMicro)],
          [t.cost, fmtCents(p.costCents)],
          [t.avgPrice, p.avgPriceE4 === null ? "–" : fmtPriceE4(p.avgPriceE4)],
          [
            t.price,
            <Figure value={fmtPriceE4(p.priceE4)} more={priceSource(origin, p.priceDate)} />,
          ],
          [t.value, fmtCents(p.valueCents)],
          [t.gain, <Figure value={fmtCents(p.gainCents, true)} more={gainPct} />],
          [t.dividends, fmtCents(p.dividendsCents)],
          [t.gainWithDividends, fmtCents(p.gainWithDividendsCents, true)],
        ]}
      />
      <p className="fin-hint">{t.beforeTax}</p>
    </Card>
  );
}

export function PositionCosts({ p }: { p: DepotPositionStats }) {
  const t = useTexts(TEXTS);
  const s = useTexts(SECTION_TEXTS);
  const items: [string, string][] = [
    [s.costPerHoldings, fmtCents(p.costCents)],
    [s.paidPerBookings, fmtCents(p.cashPaidCents)],
  ];
  if (p.costDiffCents !== null) items.push([s.difference, fmtCents(p.costDiffCents, true)]);
  return (
    <Card title={s.costs}>
      <DepotFacts items={items} />
      <p className="fin-hint">
        {s.feeNote}
        {p.costDiffCents === null && ` ${t.noDifference}`}
      </p>
    </Card>
  );
}

export function BookedOnlyFacts({ b }: { b: DepotBookedOnlyStats }) {
  const t = useTexts(TEXTS);
  const s = useTexts(SECTION_TEXTS);
  return (
    <Card>
      <DepotFacts
        items={[
          [s.piecesPerBookings, fmtQtyMicro(b.orderedQtyMicro)],
          [s.paidPerBookings, fmtCents(b.cashPaidCents)],
          [t.dividends, fmtCents(b.dividendsCents)],
        ]}
      />
    </Card>
  );
}

export function WatchedFacts({ w }: { w: DepotWatchedStats }) {
  const t = useTexts(TEXTS);
  const { priceSource } = useTexts(PAGE_TEXTS);
  const source = priceSource(watchedPriceOrigin(w), w.priceDate);
  return (
    <Card title={t.watched}>
      <DepotFacts
        items={[
          [t.refPrice, w.refPriceE4 === null ? "–" : fmtPriceE4(w.refPriceE4)],
          [t.price, <Figure value={fmtPriceE4(w.priceE4)} more={source} />],
          [t.change, w.changePct === null ? "–" : fmtPct(w.changePct)],
        ]}
      />
      <p className="fin-hint">{t.watchedNote}</p>
    </Card>
  );
}
