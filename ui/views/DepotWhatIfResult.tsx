import { fmtCents } from "../../shared/kernel/format.ts";
import { fmtPriceE4, fmtQtyMicro, type DepotWhatIf } from "../../shared/ledger/depot.ts";
import { useTexts } from "../language.ts";
import { TEXTS } from "./DepotDetail.texts.ts";
import { DepotFacts } from "./DepotFigures.tsx";

/** The figures of one hypothetical trade, as the server sends them. */
export function DepotWhatIfResult({ r }: { r: DepotWhatIf }) {
  const t = useTexts(TEXTS);
  const sell = r.side === "sell";
  const items: [string, string][] = [
    [t.tradeValue, fmtCents(r.tradeValueCents)],
    [t.fee, fmtCents(r.feeCents)],
    [sell ? t.proceeds : t.payment, fmtCents(r.cashCents)],
  ];
  if (sell && r.soldCostCents !== null) items.push([t.soldCost, fmtCents(r.soldCostCents)]);
  if (sell && r.resultCents !== null) items.push([t.result, fmtCents(r.resultCents, true)]);
  items.push(
    [sell ? t.remaining : t.newHolding, t.qtyAfter(fmtQtyMicro(r.qtyAfterMicro))],
    [sell ? t.remainingCost : t.newCost, fmtCents(r.costAfterCents)],
    [
      sell ? t.avgAfterSale : t.avgAfterPurchase,
      r.avgPriceAfterE4 === null ? "–" : fmtPriceE4(r.avgPriceAfterE4),
    ],
  );
  return <DepotFacts items={items} />;
}
