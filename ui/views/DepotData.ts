import type { Autosave } from "@rbe/orgme-ui";
import { useQuery } from "@tanstack/react-query";
import { useRef, useState } from "react";
import type {
  DepotBookedOnlyStats,
  DepotPositionStats,
  DepotStats,
  DepotWatchedStats,
} from "../../shared/ledger/depot.ts";
import { ledgerKeys, useLedgerApi } from "../lib/ledgerApi.ts";
import type { PriceOrigin } from "./Depot.texts.ts";

/** The figures of the depot, which the server computes (ADR-0001). */
export function useDepotStats() {
  const api = useLedgerApi();
  return useQuery({ queryKey: ledgerKeys.depot(), queryFn: api.stats.depot });
}

/** What the depot knows about one security. A held one has no watchlist part. */
export interface DepotSecurity {
  name: string;
  position?: DepotPositionStats;
  bookedOnly?: DepotBookedOnlyStats;
  watched?: DepotWatchedStats;
}

export function findSecurity(data: DepotStats, isin: string): DepotSecurity | undefined {
  const position = data.positions.find((p) => p.isin === isin);
  const bookedOnly = data.bookedOnly.find((b) => b.isin === isin);
  const watched = position ? undefined : data.watched.find((w) => w.isin === isin);
  if (!position && !bookedOnly && !watched) return undefined;
  const name = position?.name ?? bookedOnly?.name ?? watched?.name ?? isin;
  return { name, position, bookedOnly, watched };
}

/** Where the price of a watched security comes from. A held one has the price of its position. */
export function watchedPriceOrigin(w: DepotWatchedStats): PriceOrigin {
  if (w.priceSource === "manual") return "manual";
  return w.held ? "holdings" : "watchlist";
}

/**
 * The one row of a table whose price form is open. Closing it returns the focus.
 * The form stays while it holds a change that is not stored.
 */
export function useRowEditor() {
  const openForm = useRef<Autosave | null>(null);
  const [editingIsin, setEditingIsin] = useState<string | null>(null);
  const opener = useRef<HTMLButtonElement | null>(null);

  async function toggle(isin: string, button: HTMLButtonElement) {
    // Without an open form, the row opens with the click itself.
    if (openForm.current && !(await openForm.current.flush())) return;
    opener.current = button;
    setEditingIsin((now) => (now === isin ? null : isin));
  }
  function close() {
    setEditingIsin(null);
    opener.current?.focus();
  }
  return { editingIsin, openForm, toggle, close };
}
