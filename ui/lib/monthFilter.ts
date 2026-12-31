import { useSyncExternalStore } from "react";
import type { MonthKey } from "../../shared/kernel/types.ts";

// The selected month holds for every page: March in the Haushaltsbuch is March
// on the Dashboard. The tab keeps it, because a link between two pages loads
// the page again. `null` means that the owner has chosen no month yet. Then a
// page takes the newest month that the server names.

const STORAGE_KEY = "finance.month";
const listeners = new Set<() => void>();

function readMonth(): MonthKey | null {
  const stored = sessionStorage.getItem(STORAGE_KEY) ?? "";
  return /^\d{4}-\d{2}$/.test(stored) ? stored : null;
}

function setFilterMonth(month: MonthKey): void {
  sessionStorage.setItem(STORAGE_KEY, month);
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export interface MonthFilter {
  filterMonth: MonthKey | null;
  setFilterMonth: (month: MonthKey) => void;
}

export function useMonthFilter(): MonthFilter {
  const filterMonth = useSyncExternalStore(subscribe, readMonth);
  return { filterMonth, setFilterMonth };
}
