import { Btn, leaveWhenStored, useAutosave, type Autosave } from "@rbe/orgme-ui";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useId, useState, type FormEvent, type RefObject } from "react";
import { localDateKey } from "../../shared/kernel/dateKey.ts";
import {
  fmtPriceE4,
  parseGermanPriceToE4,
  type DepotPositionStats,
  type DepotPriceRequest,
  type DepotPriceSource,
  type DepotWatchedStats,
} from "../../shared/ledger/depot.ts";
import { Alert } from "../components/Alert.tsx";
import { CloseButtons, SaveLine, type InvalidField } from "../components/SaveLine.tsx";
import { useTexts } from "../language.ts";
import { useProblem } from "../lib/http.ts";
import { ledgerKeys, useLedgerApi } from "../lib/ledgerApi.ts";
import { useStoreWrite } from "../lib/storeWrite.ts";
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

/** Stores the entered price. The price goes as typed; the server parses it. */
function usePriceStore(isin: string) {
  const api = useLedgerApi();
  const qc = useQueryClient();
  const { mutateAsync } = useMutation({
    meta: { errorHandledLocally: true },
    mutationFn: (entry: DepotPriceRequest) => api.depot.putPrice(isin, entry),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ledgerKeys.depot() }),
  });
  return useStoreWrite(mutateAsync);
}

/** Removes the entered price, so that the price of the bank counts again. */
function usePriceReset(isin: string, onDone: () => void) {
  const api = useLedgerApi();
  const qc = useQueryClient();
  return useMutation({
    meta: { errorHandledLocally: true },
    mutationFn: () => api.depot.deletePrice(isin),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ledgerKeys.depot() });
      onDone();
    },
  });
}

/** The typed price and date, and the first of them that cannot be stored. */
function usePriceDraft() {
  const t = useTexts(TEXTS);
  const today = localDateKey();
  const [typed, setTyped] = useState({ price: "", date: today });
  function problem(): InvalidField | undefined {
    if (!parseGermanPriceToE4(typed.price)) return { field: t.priceInput, reason: t.priceInvalid };
    // A year that is still being typed gives a date of a year such as 0002.
    if (typed.date < "1900" || typed.date > today) {
      return { field: t.date, reason: t.dateInvalid };
    }
  }
  const change = (patch: Partial<typeof typed>) => setTyped((before) => ({ ...before, ...patch }));
  return { typed, change, today, invalid: problem() };
}

type PriceDraft = ReturnType<typeof usePriceDraft>;

function PriceFields({ draft }: { draft: PriceDraft }) {
  const t = useTexts(TEXTS);
  const id = useId();
  return (
    <div className="fin-toolbar">
      <div className="fin-field">
        <label htmlFor={`${id}-price`}>{t.priceInput}</label>
        <input
          id={`${id}-price`}
          type="text"
          inputMode="decimal"
          autoComplete="off"
          placeholder={t.priceExample}
          value={draft.typed.price}
          onChange={(e) => draft.change({ price: e.target.value })}
          autoFocus
        />
      </div>
      <div className="fin-field">
        <label htmlFor={`${id}-date`}>{t.date}</label>
        <input
          id={`${id}-date`}
          type="date"
          max={draft.today}
          value={draft.typed.date}
          onChange={(e) => draft.change({ date: e.target.value })}
        />
      </div>
    </div>
  );
}

interface DepotPriceFormProps {
  target: DepotPriceTarget;
  /** Lets the table ask whether the form may go. */
  saveRef: RefObject<Autosave | null>;
  onDone: () => void;
}

export function DepotPriceForm({ target: p, saveRef, onDone }: DepotPriceFormProps) {
  const t = useTexts(TEXTS);
  const problem = useProblem();
  const draft = usePriceDraft();
  const value = draft.invalid ? null : draft.typed;
  const save = useAutosave(value, usePriceStore(p.isin), {
    typed: draft.typed,
    holdWhileTyping: true,
    ref: saveRef,
  });
  const reset = usePriceReset(p.isin, onDone);
  const close = () => void leaveWhenStored(save, onDone);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    close();
  };
  /** A price that still waits must not come back after the removal. */
  async function takeBankPrice() {
    if (!(await save.flush())) save.discard();
    reset.mutate();
  }

  return (
    <form
      className="fin-form fin-depot-form"
      aria-label={t.enterPrice(p.name)}
      onSubmit={submit}
      onKeyDown={(e) => {
        if (e.key === "Escape") close();
      }}
      onBlur={save.onBlur}
      noValidate
    >
      <PriceFields draft={draft} />
      <p className="fin-hint">
        {t.bankPrice(p.bankList, fmtPriceE4(p.bankPriceE4), p.bankPriceDate)}
      </p>
      <SaveLine save={save} failed={t.notSaved} invalid={save.stuck ? draft.invalid : undefined} />
      <Alert messages={reset.error ? [`${t.notRemoved}: ${problem(reset.error)}`] : []} />
      <div className="fin-toolbar">
        <CloseButtons save={save} onDone={onDone} submit />
        {p.priceSource === "manual" && (
          <Btn
            variant="secondary"
            size="sm"
            disabled={reset.isPending}
            aria-label={`${t.useBankPrice(p.bankList)}: ${p.name}`}
            onClick={() => void takeBankPrice()}
          >
            {t.useBankPrice(p.bankList)}
          </Btn>
        )}
      </div>
    </form>
  );
}
