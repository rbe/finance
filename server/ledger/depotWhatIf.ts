import {
  avgPriceE4,
  costShareCents,
  isIsin,
  parseGermanFeeToCents,
  parseGermanPriceToE4,
  parseGermanQtyToMicro,
  valueCents,
  type DepotPosition,
  type DepotPositionsDoc,
  type DepotWatchlistDoc,
  type DepotTradeSide,
  type DepotWhatIf,
  type PriceE4,
  type QtyMicro,
} from "../../shared/ledger/depot.ts";
import type { Cents } from "../../shared/kernel/money.ts";

/** One hypothetical trade, as the route has read and checked it. */
export interface DepotTrade {
  side: DepotTradeSide;
  qtyMicro: QtyMicro;
  priceE4: PriceE4;
  feeCents: Cents;
}

/** What the query of `GET /api/stats/depot/what-if` gives: a trade, or a German 400 message. */
export type DepotTradeQuery = { isin: string; trade: DepotTrade } | { error: string };

const text = (v: unknown): string | null => (typeof v === "string" ? v : null);

/**
 * Read and check the what-if query: `isin`, `side` (`buy` or `sell`), `qty`
 * and `price` as German decimals above 0, and an optional `fee` (German, at
 * most 2 decimals, 0 or more). The parsers never round.
 */
export function parseDepotTradeQuery(q: Record<string, unknown>): DepotTradeQuery {
  const isin = text(q.isin) ?? "";
  if (!isIsin(isin)) return { error: "Keine gültige ISIN" };
  const side = text(q.side);
  if (side !== "buy" && side !== "sell") return { error: "Bitte Kaufen oder Verkaufen wählen" };
  const qtyMicro = parseGermanQtyToMicro(text(q.qty) ?? "");
  if (qtyMicro === null || qtyMicro === 0)
    return {
      error:
        "Stückzahl nicht lesbar — bitte eine Zahl größer als 0 mit höchstens 6 Nachkommastellen eingeben",
    };
  const priceE4 = parseGermanPriceToE4(text(q.price) ?? "");
  if (priceE4 === null || priceE4 === 0)
    return {
      error:
        "Kurs nicht lesbar — bitte eine Zahl größer als 0 mit höchstens 4 Nachkommastellen eingeben",
    };
  const feeText = text(q.fee)?.trim() ?? "";
  const feeCents = feeText === "" ? 0 : parseGermanFeeToCents(feeText);
  if (feeCents === null)
    return {
      error: "Gebühr nicht lesbar — bitte einen Betrag mit höchstens 2 Nachkommastellen eingeben",
    };
  return { isin, trade: { side, qtyMicro, priceE4, feeCents } };
}

/**
 * Was-wäre-wenn for a held position (ADR-0023, slice 4). Pure; stores
 * nothing. Sell: proceeds less fee, the sold share of Kaufwert at average
 * cost, the result before tax, and what remains. Buy: the payment, the new
 * quantity, the new Kaufwert, and the new average price, which is also the
 * break-even price. The caller has checked that a sale does not exceed the
 * held quantity.
 */
export function buildDepotWhatIf(position: DepotPosition, trade: DepotTrade): DepotWhatIf {
  const tradeValue = valueCents(trade.qtyMicro, trade.priceE4);
  const base = {
    isin: position.isin,
    side: trade.side,
    qtyMicro: trade.qtyMicro,
    priceE4: trade.priceE4,
    feeCents: trade.feeCents,
    tradeValueCents: tradeValue,
  };
  if (trade.side === "buy") {
    const qtyAfter = position.qtyMicro + trade.qtyMicro;
    const costAfter = position.costCents + tradeValue + trade.feeCents;
    return {
      ...base,
      cashCents: tradeValue + trade.feeCents,
      soldCostCents: null,
      resultCents: null,
      qtyAfterMicro: qtyAfter,
      costAfterCents: costAfter,
      avgPriceAfterE4: avgPriceE4(costAfter, qtyAfter),
    };
  }
  const proceeds = tradeValue - trade.feeCents;
  const soldCost = costShareCents(position.costCents, trade.qtyMicro, position.qtyMicro);
  const qtyAfter = position.qtyMicro - trade.qtyMicro;
  const costAfter = position.costCents - soldCost;
  return {
    ...base,
    cashCents: proceeds,
    soldCostCents: soldCost,
    resultCents: proceeds - soldCost,
    qtyAfterMicro: qtyAfter,
    costAfterCents: costAfter,
    avgPriceAfterE4: avgPriceE4(costAfter, qtyAfter),
  };
}

/**
 * True when every figure of the answer is an exact integer. The parsers bound
 * each input to a safe integer, but a product of two of them can pass 2^53;
 * such an answer would be silently imprecise, so the route refuses it.
 */
export function isExactDepotWhatIf(w: DepotWhatIf): boolean {
  return Object.values(w).every((v) => typeof v !== "number" || Number.isSafeInteger(v));
}

/** What `answerDepotWhatIf` gives: the what-if, or a status with German copy. */
export type DepotWhatIfAnswer = { whatIf: DepotWhatIf } | { status: 400 | 404; error: string };

/**
 * A watched security that is not held, as a position of nothing: a buy is
 * then the first purchase, and its average price the break-even price
 * (slice 6).
 */
function watchedAsEmptyPosition(
  watchlist: DepotWatchlistDoc | null,
  isin: string,
): DepotPosition | undefined {
  const w = watchlist?.securities.find((s) => s.isin === isin);
  return w
    ? {
        isin: w.isin,
        name: w.name,
        wkn: "",
        kind: w.kind,
        qtyMicro: 0,
        costCents: 0,
        priceE4: w.priceE4,
        priceDate: w.priceDate,
      }
    : undefined;
}

/**
 * The what-if for a raw query against the stored snapshot and watchlist, with
 * every refusal of `GET /api/stats/depot/what-if`. The route and the
 * assistant's `simulate_trade` tool share it, so both answer the same
 * numbers. A buy may name a held or a watched security; a sale only a held one.
 */
export function answerDepotWhatIf(
  query: Record<string, unknown>,
  snapshot: DepotPositionsDoc | null,
  watchlist: DepotWatchlistDoc | null = null,
): DepotWhatIfAnswer {
  const q = parseDepotTradeQuery(query);
  if ("error" in q) return { status: 400, error: q.error };
  const position =
    snapshot?.positions.find((p) => p.isin === q.isin) ??
    (q.trade.side === "buy" ? watchedAsEmptyPosition(watchlist, q.isin) : undefined);
  if (!position)
    return {
      status: 404,
      error: "Dieses Wertpapier ist nicht im Depotbestand",
    };
  if (q.trade.side === "sell" && q.trade.qtyMicro > position.qtyMicro)
    return {
      status: 400,
      error: "Du kannst nicht mehr Stück verkaufen, als im Bestand sind",
    };
  const whatIf = buildDepotWhatIf(position, q.trade);
  if (!isExactDepotWhatIf(whatIf))
    return {
      status: 400,
      error: "Die Zahlen sind zu groß, um genau zu rechnen",
    };
  return { whatIf };
}
