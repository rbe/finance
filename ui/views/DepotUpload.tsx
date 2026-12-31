import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState, type ChangeEvent } from "react";
import type {
  DepotPositionsUploadResponse,
  DepotWatchlistUploadResponse,
} from "../../shared/ledger/depot.ts";
import { Alert } from "../components/Alert.tsx";
import { useTexts } from "../language.ts";
import { useProblem } from "../lib/http.ts";
import { ledgerKeys, useLedgerApi } from "../lib/ledgerApi.ts";
import { TEXTS } from "./Depot.texts.ts";

/** What the last upload answered. It holds no text, so the note follows the language. */
type Outcome =
  | { list: "positions"; answer: DepotPositionsUploadResponse }
  | { list: "watchlist"; answer: DepotWatchlistUploadResponse }
  | { list: "failed"; error: unknown };

function useUpload(
  send: (bytes: ArrayBuffer) => Promise<Outcome>,
  onOutcome: (outcome: Outcome | null) => void,
) {
  const qc = useQueryClient();
  return useMutation({
    meta: { errorHandledLocally: true },
    mutationFn: async (file: File) => send(await file.arrayBuffer()),
    onMutate: () => onOutcome(null),
    onSuccess: async (outcome) => {
      onOutcome(outcome);
      await qc.invalidateQueries({ queryKey: ledgerKeys.depot() });
    },
    onError: (error) => onOutcome({ list: "failed", error }),
  });
}

interface CsvPickProps {
  label: string;
  disabled: boolean;
  onPick: (file: File) => void;
}

function CsvPick({ label, disabled, onPick }: CsvPickProps) {
  function pick(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (file) onPick(file);
  }
  return (
    <label className="ui-btn ui-btn--secondary fin-depot-pick">
      {label}
      <input
        type="file"
        accept=".csv"
        className="ui-visually-hidden"
        disabled={disabled}
        onChange={pick}
      />
    </label>
  );
}

function Outcomes({ outcome }: { outcome: Outcome | null }) {
  const t = useTexts(TEXTS);
  const problem = useProblem();
  if (!outcome) return null;
  if (outcome.list === "failed")
    return <Alert messages={[`${t.uploadFailed}: ${problem(outcome.error)}`]} />;
  return (
    <p className="fin-hint" role="status">
      {outcome.list === "positions"
        ? t.positionsNote(outcome.answer)
        : t.watchlistNote(outcome.answer)}
    </p>
  );
}

/** Uploads the two exports of the bank as their bytes. The server parses them. */
export function DepotUpload() {
  const t = useTexts(TEXTS);
  const api = useLedgerApi();
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const positions = useUpload(
    async (bytes) => ({ list: "positions", answer: await api.depot.uploadPositions(bytes) }),
    setOutcome,
  );
  const watchlist = useUpload(
    async (bytes) => ({ list: "watchlist", answer: await api.depot.uploadWatchlist(bytes) }),
    setOutcome,
  );
  return (
    <div className="fin-stack">
      <div className="fin-toolbar">
        <CsvPick
          label={t.uploadPositions}
          disabled={positions.isPending}
          onPick={positions.mutate}
        />
        <CsvPick
          label={t.uploadWatchlist}
          disabled={watchlist.isPending}
          onPick={watchlist.mutate}
        />
      </div>
      <Outcomes outcome={outcome} />
    </div>
  );
}
