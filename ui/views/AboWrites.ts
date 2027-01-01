import { useMutation, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { useState } from "react";
import type { RecurringRule } from "../../shared/kernel/types.ts";
import { invalidateLedgerData, ledgerKeys, useLedgerApi } from "../lib/ledgerApi.ts";
import type { AboAction } from "./Abos.texts.ts";

interface Failure {
  action: AboAction;
  error: unknown;
}

interface AboWriteEvents {
  /** An action of a dialog succeeded. */
  onSaved: () => void;
  onRuleCreated: (rule: RecurringRule) => void;
}

/** The rules and every figure, which a write of the page can change. */
function reload(qc: QueryClient) {
  return Promise.all([
    qc.invalidateQueries({ queryKey: ledgerKeys.recurringRules() }),
    invalidateLedgerData(qc),
  ]);
}

/** The write of a dialog that stores each change. It rejects, and the dialog shows why. */
function useAboStore<Input>(mutationFn: (input: Input) => Promise<unknown>) {
  const qc = useQueryClient();
  const { mutateAsync } = useMutation({
    meta: { errorHandledLocally: true },
    mutationFn,
    // The change is stored with the answer. The form does not wait for the figures.
    onSuccess: () => void reload(qc),
  });
  return mutateAsync;
}

/** A write that keeps its failure for the page, and reloads what it changed. */
function useAboWrite<Input, Output>(
  action: AboAction,
  mutationFn: (input: Input) => Promise<Output>,
  setFailure: (failure: Failure | null) => void,
  then?: (output: Output) => void,
) {
  const qc = useQueryClient();
  return useMutation({
    meta: { errorHandledLocally: true },
    mutationFn,
    onMutate: () => setFailure(null),
    onSuccess: async (output: Output) => {
      await reload(qc);
      then?.(output);
    },
    onError: (error) => setFailure({ action, error }),
  });
}

/** Every write of the page. `failure` is the last one that the server refused. */
export function useAboWrites({ onSaved, onRuleCreated }: AboWriteEvents) {
  const api = useLedgerApi();
  const [failure, setFailure] = useState<Failure | null>(null);
  return {
    failure,
    ignore: useAboWrite("ignore", api.recurring.ignore, setFailure),
    categorize: useAboWrite(
      "categorize",
      ({ key, catId }: { key: string; catId: string }) => api.recurring.recategorize(key, catId),
      setFailure,
      onSaved,
    ),
    reminder: useAboWrite(
      "reminder",
      ({ key, date }: { key: string; date: string | null }) => api.recurring.reminder(key, date),
      setFailure,
    ),
    storeReminder: useAboStore(({ key, date }: { key: string; date: string | null }) =>
      api.recurring.reminder(key, date),
    ),
    createRule: useAboWrite(
      "createRule",
      ({ key, direction }: { key: string; direction: RecurringRule["direction"] }) =>
        api.recurring.ruleFromDetection(key, direction),
      setFailure,
      onRuleCreated,
    ),
    storeRule: useAboStore(api.recurring.updateRule),
    deleteRule: useAboWrite("deleteRule", api.recurring.deleteRule, setFailure, onSaved),
  };
}

export type AboWrites = ReturnType<typeof useAboWrites>;
