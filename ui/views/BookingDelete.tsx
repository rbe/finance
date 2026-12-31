import { useMutation, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, Trash2 } from "lucide-react";
import { useEffect, useState } from "react";
import type { TxRow } from "../../shared/kernel/types.ts";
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
  name: string;
  armed: boolean;
  disabled: boolean;
  onClick: () => void;
}

export function DeleteButton({ name, armed, disabled, onClick }: DeleteButtonProps) {
  const t = useTexts(TEXTS);
  const Icon = armed ? AlertTriangle : Trash2;
  return (
    <button
      type="button"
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
