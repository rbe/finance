import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import type { ImportCommitRequest } from "../../shared/kernel/types.ts";
import { invalidateLedgerData, useLedgerApi, type LedgerApi } from "../lib/ledgerApi.ts";
import type { ImportBatch } from "./ImportFiles.ts";
import { suggestedCategory, type ImportSelection } from "./ImportSelection.ts";

/** Rows per `POST /api/import/commit`, far below the 10 MB body limit. */
const BATCH_ROWS = 1000;
const DONE_MS = 3000;

/** A part that was not stored: a month that the server named, or a whole request. */
export type CommitFailure = { month: string; reason: string } | { error: unknown };

interface CommitResult {
  added: number;
  removed: number;
  failures: CommitFailure[];
}

type CommitInput = Pick<ImportSelection, "chosen" | "kept"> & { batch: ImportBatch };

/** Only the categories that the owner changed. The server computes the rest again. */
function picksOf({ batch, chosen }: CommitInput): Record<string, string> {
  return Object.fromEntries(
    batch.rows.flatMap(({ txId }) => {
      const cat = chosen[txId];
      return cat && cat !== suggestedCategory(batch, txId) ? [[txId, cat]] : [];
    }),
  );
}

/** The requests of one import. The cancelled rows go with the first, even without new rows. */
function requestsOf(input: CommitInput): ImportCommitRequest[] {
  const { batch, kept } = input;
  const picks = picksOf(input);
  const remove = batch.cancelled
    .filter(({ txId }) => !kept.has(txId))
    .map(({ month, txId }) => ({ month, txId }));
  const count = Math.max(Math.ceil(batch.rows.length / BATCH_ROWS), remove.length > 0 ? 1 : 0);
  return Array.from({ length: count }, (_, i) => {
    const rows = batch.rows.slice(i * BATCH_ROWS, (i + 1) * BATCH_ROWS);
    return {
      ...(i === 0 && remove.length > 0 ? { remove } : {}),
      transactions: rows,
      picks: Object.fromEntries(
        rows.filter(({ txId }) => txId in picks).map(({ txId }) => [txId, picks[txId]]),
      ),
    };
  });
}

/** Stops at the first request that fails. A second commit adds only what is missing. */
async function send(api: LedgerApi, requests: ImportCommitRequest[]): Promise<CommitResult> {
  const result: CommitResult = { added: 0, removed: 0, failures: [] };
  for (const body of requests) {
    try {
      const answer = await api.import.commit(body);
      result.added += answer.added;
      result.removed += answer.removed;
      result.failures.push(
        ...answer.failures.map(({ month, error }) => ({ month, reason: error })),
      );
    } catch (error) {
      result.failures.push({ error });
      break;
    }
  }
  return result;
}

/** Takes the message of a finished import away after a moment. */
function useShortly<T>(): [T | null, (value: T | null) => void] {
  const [value, setValue] = useState<T | null>(null);
  useEffect(() => {
    if (value === null) return;
    const timer = setTimeout(() => setValue(null), DONE_MS);
    return () => clearTimeout(timer);
  }, [value]);
  return [value, setValue];
}

export function useCommitImport(onStored: () => void) {
  const api = useLedgerApi();
  const qc = useQueryClient();
  const [failures, setFailures] = useState<CommitFailure[]>([]);
  const [done, setDone] = useShortly<Omit<CommitResult, "failures">>();
  const mutation = useMutation({
    meta: { errorHandledLocally: true },
    mutationFn: (input: CommitInput) => send(api, requestsOf(input)),
    onSuccess: async ({ added, removed, failures: failed }) => {
      if (failed.length > 0) {
        // The preview stays, so that the owner sees that a part is missing.
        setFailures(failed);
        if (added > 0 || removed > 0) await invalidateLedgerData(qc);
        return;
      }
      await invalidateLedgerData(qc);
      setDone({ added, removed });
      onStored();
    },
    onError: (error) => setFailures([{ error }]),
  });

  function commit(input: CommitInput) {
    setFailures([]);
    setDone(null);
    mutation.mutate(input);
  }

  return { commit, failures, done, pending: mutation.isPending };
}
