import { Btn } from "@rbe/orgme-ui";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useId, useState, type FormEvent } from "react";
import { localDateKey } from "../../shared/kernel/dateKey.ts";
import {
  fmtPriceE4,
  type DepotPositionStats,
  type DepotPriceRequest,
  type DepotPriceSource,
  type DepotWatchedStats,
} from "../../shared/ledger/depot.ts";
import { Alert } from "../components/Alert.tsx";
import { useTexts } from "../language.ts";
import { useProblem } from "../lib/http.ts";
import { ledgerKeys, useLedgerApi } from "../lib/ledgerApi.ts";
import { TEXTS, type BankList } from "./Depot.texts.ts";

/** The security a price is entered for, and the price of the bank that it replaces. */
export interface DepotPriceTarget {
  isin: string;
  name: string;
  priceSource: DepotPriceSource;
  bankPriceE4: number;
  bankPriceDate: string;
  bankList: BankList;
}

export const positionPriceTarget = (p: DepotPositionStats): DepotPriceTarget => ({
  isin: p.isin,
  name: p.name,
  priceSource: p.priceSource,
  bankPriceE4: p.snapshotPriceE4,
  bankPriceDate: p.snapshotPriceDate,
  bankList: "holdings",
});

export const watchedPriceTarget = (w: DepotWatchedStats): DepotPriceTarget => ({
  isin: w.isin,
  name: w.name,
  priceSource: w.priceSource,
  bankPriceE4: w.listPriceE4,
  bankPriceDate: w.listPriceDate,
  bankList: "watchlist",
});

interface Failure {
  write: "save" | "reset";
  error: unknown;
}

/**
 * Stores the entered price, or removes it when there is no entry. The price goes
 * as typed; the server parses it.
 */
function usePriceWrite(isin: string, onDone: () => void) {
  const api = useLedgerApi();
  const qc = useQueryClient();
  const [failure, setFailure] = useState<Failure | null>(null);
  const mutation = useMutation({
    meta: { errorHandledLocally: true },
    mutationFn: async (entry: DepotPriceRequest | null) => {
      if (entry) await api.depot.putPrice(isin, entry);
      else await api.depot.deletePrice(isin);
    },
    onMutate: () => setFailure(null),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ledgerKeys.depot() });
      onDone();
    },
    onError: (error, entry) => setFailure({ write: entry ? "save" : "reset", error }),
  });
  return { write: mutation.mutate, busy: mutation.isPending, failure };
}

interface DepotPriceFormProps {
  target: DepotPriceTarget;
  onDone: () => void;
}

export function DepotPriceForm({ target: p, onDone }: DepotPriceFormProps) {
  const t = useTexts(TEXTS);
  const problem = useProblem();
  const id = useId();
  const today = localDateKey();
  const [price, setPrice] = useState("");
  const [date, setDate] = useState(today);
  const { write, busy, failure } = usePriceWrite(p.isin, onDone);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    write({ price, date });
  };
  const failed = failure?.write === "reset" ? t.notRemoved : t.notSaved;

  return (
    <form className="fin-form fin-depot-form" aria-label={t.enterPrice(p.name)} onSubmit={submit}>
      <div className="fin-toolbar">
        <div className="fin-field">
          <label htmlFor={`${id}-price`}>{t.priceInput}</label>
          <input
            id={`${id}-price`}
            type="text"
            inputMode="decimal"
            autoComplete="off"
            placeholder={t.priceExample}
            value={price}
            onChange={(e) => setPrice(e.target.value)}
            required
            autoFocus
          />
        </div>
        <div className="fin-field">
          <label htmlFor={`${id}-date`}>{t.date}</label>
          <input
            id={`${id}-date`}
            type="date"
            max={today}
            value={date}
            onChange={(e) => setDate(e.target.value)}
            required
          />
        </div>
      </div>
      <p className="fin-hint">
        {t.bankPrice(p.bankList, fmtPriceE4(p.bankPriceE4), p.bankPriceDate)}
      </p>
      <Alert messages={failure ? [`${failed}: ${problem(failure.error)}`] : []} />
      <div className="fin-toolbar">
        <Btn type="submit" size="sm" disabled={busy}>
          {t.save}
        </Btn>
        {p.priceSource === "manual" && (
          <Btn
            variant="secondary"
            size="sm"
            disabled={busy}
            aria-label={`${t.useBankPrice(p.bankList)}: ${p.name}`}
            onClick={() => write(null)}
          >
            {t.useBankPrice(p.bankList)}
          </Btn>
        )}
        <Btn variant="ghost" size="sm" disabled={busy} onClick={onDone}>
          {t.cancel}
        </Btn>
      </div>
    </form>
  );
}
