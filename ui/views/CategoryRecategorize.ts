import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { invalidateLedgerData, useLedgerApi } from "../lib/ledgerApi.ts";

const RESULT_MS = 4000;

export type RecategorizeState =
  | { step: "running" }
  | { step: "done"; updated: number; months: number; kept: number }
  | { step: "failed"; error: unknown };

/** Sorts every stored booking again by the keyword rules, and says how it went. */
export function useRecategorize() {
  const api = useLedgerApi();
  const qc = useQueryClient();
  const [state, setState] = useState<RecategorizeState | null>(null);
  const mutation = useMutation({
    meta: { errorHandledLocally: true },
    mutationFn: api.recategorizeAll,
    onSuccess: async ({ updated, months, kept }) => {
      setState({ step: "done", updated, months, kept });
      await invalidateLedgerData(qc);
    },
    onError: (error) => setState({ step: "failed", error }),
  });

  useEffect(() => {
    if (state === null || state.step === "running") return;
    const timer = setTimeout(() => setState(null), RESULT_MS);
    return () => clearTimeout(timer);
  }, [state]);

  function start() {
    setState({ step: "running" });
    mutation.mutate();
  }

  return { state, start };
}
