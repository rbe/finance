import { useEffect, useRef } from "react";
import type { RecurringItem, RecurringStats } from "../../shared/kernel/types.ts";

export type AboListName = "items" | "unconfirmed" | "income";

interface Ignored {
  key: string;
  list: AboListName;
  next?: string;
}

const LISTS: AboListName[] = ["items", "unconfirmed", "income"];

function placeOf(stats: RecurringStats, key: string): Ignored | null {
  for (const list of LISTS) {
    const at = stats[list].findIndex((item) => item.key === key);
    if (at >= 0) return { key, list, next: stats[list][at + 1]?.key };
  }
  return null;
}

function rowButton(root: HTMLElement, key: string): HTMLElement | null {
  const names = Array.from(root.querySelectorAll<HTMLElement>("[data-series]"));
  const name = names.find((element) => element.dataset.series === key);
  return name?.closest("button") ?? null;
}

/** An empty list may vanish with its heading; the first list always stays. */
function heading(root: HTMLElement, list: AboListName): HTMLElement | null {
  return (
    root.querySelector<HTMLElement>(`[data-list="${list}"]`) ??
    root.querySelector<HTMLElement>('[data-list="items"]')
  );
}

/**
 * The row of an ignored series goes away with the focus on it. The focus then
 * moves to the next row, else to the heading of the list.
 */
export function useFocusAfterIgnore(stats: RecurringStats) {
  const root = useRef<HTMLDivElement>(null);
  const ignored = useRef<Ignored | null>(null);
  useEffect(() => {
    const place = ignored.current;
    if (!place || !root.current || placeOf(stats, place.key)) return;
    ignored.current = null;
    // The owner may be somewhere else by now.
    if (document.activeElement && document.activeElement !== document.body) return;
    const next = place.next ? rowButton(root.current, place.next) : null;
    (next ?? heading(root.current, place.list))?.focus();
  }, [stats]);
  const remember = (item: RecurringItem) => {
    ignored.current = placeOf(stats, item.key);
  };
  return { root, remember };
}
