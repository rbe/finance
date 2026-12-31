import { useMutation, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, Trash2 } from "lucide-react";
import { useEffect, useRef, useState, type RefObject } from "react";
import type { TransactionGroup, TxRow } from "../../shared/kernel/types.ts";
import { useTexts } from "../language.ts";
import { useProblem } from "../lib/http.ts";
import { invalidateLedgerData, useLedgerApi } from "../lib/ledgerApi.ts";
import { TEXTS } from "./BookingList.texts.ts";

const ARMED_MS = 2500;

/** The first click of a delete arms it. The second click, soon after, deletes. */
export function useArmed(): [string | null, (id: string | null) => void] {
  const [armed, setArmed] = useState<string | null>(null);
  useEffect(() => {
    if (armed === null) return;
    const timer = setTimeout(() => setArmed(null), ARMED_MS);
    return () => clearTimeout(timer);
  }, [armed]);
  return [armed, setArmed];
}

interface DeleteButtonProps {
  /** Marks the button of a booking row, so that the focus can find the row. */
  rowId?: string;
  name: string;
  armed: boolean;
  disabled: boolean;
  onClick: () => void;
}

export function DeleteButton({ rowId, name, armed, disabled, onClick }: DeleteButtonProps) {
  const t = useTexts(TEXTS);
  const Icon = armed ? AlertTriangle : Trash2;
  return (
    <button
      type="button"
      data-row={rowId}
      className={`ui-btn ui-btn--ghost ui-btn--sm${armed ? " fin-buch-armed" : ""}`}
      aria-label={armed ? t.confirmRemove(name) : t.remove(name)}
      title={armed ? t.confirmTitle : t.removeTitle}
      disabled={disabled}
      onClick={onClick}
    >
      <Icon size={14} aria-hidden="true" />
    </button>
  );
}

export interface DeleteBooking {
  remove: (row: TxRow) => void;
  pendingId: string | null;
  failures: string[];
}

/** Deletes one booking. The server deletes its sidecar entry too (ADR-0017). */
export function useDeleteBooking(): DeleteBooking {
  const t = useTexts(TEXTS);
  const problem = useProblem();
  const api = useLedgerApi();
  const queryClient = useQueryClient();
  const mutation = useMutation({
    meta: { errorHandledLocally: true },
    mutationFn: (row: TxRow) => api.tx.delete(row.date.slice(0, 7), row.txId),
    onSuccess: () => invalidateLedgerData(queryClient),
  });
  return {
    remove: mutation.mutate,
    pendingId: mutation.isPending ? mutation.variables.txId : null,
    failures: mutation.error ? [`${t.removeFailed}: ${problem(mutation.error)}`] : [],
  };
}

function openingButtonOf(list: HTMLElement | null, rowId: string): HTMLElement | null {
  const buttons = [...(list?.querySelectorAll<HTMLElement>("[data-row]") ?? [])];
  const row = buttons.find((button) => button.dataset.row === rowId)?.closest("li");
  return row?.querySelector<HTMLElement>(".fin-row-open") ?? null;
}

interface ListFocus {
  groups: TransactionGroup[];
  list: RefObject<HTMLElement | null>;
  heading: RefObject<HTMLElement | null>;
}

/**
 * The same deletion, which also moves the focus when the row is gone: to the
 * next row, else to the heading of the list.
 */
export function useFocusAfterDelete(deletion: DeleteBooking, focus: ListFocus): DeleteBooking {
  const { groups, list, heading } = focus;
  const pending = useRef<{ removed: string; next: string | undefined } | null>(null);
  const failed = deletion.failures.length > 0;
  useEffect(() => {
    if (failed) pending.current = null;
  }, [failed]);
  useEffect(() => {
    const waiting = pending.current;
    if (!waiting) return;
    const ids = groups.flatMap((group) => group.transactions.map((row) => row.txId));
    if (ids.includes(waiting.removed)) return;
    pending.current = null;
    const next = waiting.next ? openingButtonOf(list.current, waiting.next) : null;
    (next ?? heading.current)?.focus();
  }, [groups, list, heading]);

  const remove = (row: TxRow) => {
    const rows = groups.flatMap((group) => group.transactions);
    const next = rows[rows.findIndex(({ txId }) => txId === row.txId) + 1]?.txId;
    pending.current = { removed: row.txId, next };
    deletion.remove(row);
  };
  return { ...deletion, remove };
}
