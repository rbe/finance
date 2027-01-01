import { Btn, Card } from "@rbe/orgme-ui";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useRef, useState, type FormEvent, type ReactNode, type RefObject } from "react";
import { flushSync } from "react-dom";
import { localDateKey } from "../../shared/kernel/dateKey.ts";
import { parseGermanAmountToCents } from "../../shared/kernel/money.ts";
import type { Category } from "../../shared/kernel/types.ts";
import { Alert } from "../components/Alert.tsx";
import { useTexts } from "../language.ts";
import { useProblem } from "../lib/http.ts";
import { invalidateLedgerData, useLedgerApi } from "../lib/ledgerApi.ts";
import { TEXTS } from "./Haushaltsbuch.texts.ts";

interface BookingDraft {
  date: string;
  desc: string;
  /** As typed, in the German form. */
  amount: string;
  cat: string;
  type: "expense" | "income";
}

/** Built at each call, because the date must be today and not the day the tab opened. */
function emptyDraft(): BookingDraft {
  return { date: localDateKey(), desc: "", amount: "", cat: "food", type: "expense" };
}

function useCreateBooking(onDone: () => void) {
  const api = useLedgerApi();
  const queryClient = useQueryClient();
  return useMutation({
    meta: { errorHandledLocally: true },
    mutationFn: async (draft: BookingDraft) => {
      const size = Math.abs(parseGermanAmountToCents(draft.amount) ?? 0);
      const txId = `manual_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
      const month = draft.date.slice(0, 7);
      await api.tx.create(month, {
        txId,
        date: draft.date,
        desc: draft.desc,
        amountCents: draft.type === "expense" ? -size : size,
      });
      if (draft.cat) await api.tx.patchMeta(month, txId, { catOverride: draft.cat });
    },
    onSuccess: async () => {
      await invalidateLedgerData(queryClient);
      onDone();
    },
  });
}

interface Invalid {
  desc: boolean;
  amount: boolean;
}

const invalidOf = (draft: BookingDraft): Invalid => ({
  desc: !draft.desc.trim(),
  amount: parseGermanAmountToCents(draft.amount) === null,
});

export interface AddBooking {
  open: boolean;
  toggle: () => void;
  draft: BookingDraft;
  change: (patch: Partial<BookingDraft>) => void;
  /** Sends the new entry. With an invalid field it sends nothing and marks the field. */
  save: () => void;
  /** Closes the form without a new entry. */
  cancel: () => void;
  /** The fields to mark: none before the first try to create. */
  invalid: Invalid;
  error: Error | null;
}

/** The new entry. The page keeps it, so that closing the form loses nothing. */
export function useAddBooking(
  cats: Category[],
  opener: RefObject<HTMLButtonElement | null>,
): AddBooking {
  const [open, setOpen] = useState(false);
  const [tried, setTried] = useState(false);
  const [typed, setDraft] = useState(emptyDraft);
  const create = useCreateBooking(() => {
    setDraft(emptyDraft());
    setTried(false);
    setOpen(false);
    opener.current?.focus();
  });
  const known = cats.some(({ id }) => id === typed.cat);
  const draft = { ...typed, cat: known ? typed.cat : (cats[0]?.id ?? "") };
  const found = invalidOf(draft);
  return {
    open,
    toggle: () => {
      setTried(false);
      setOpen((value) => !value);
    },
    draft,
    change: (patch) => setDraft((previous) => ({ ...previous, ...patch })),
    save: () => {
      setTried(true);
      if (!found.desc && !found.amount) create.mutate(draft);
    },
    cancel: () => {
      setTried(false);
      setOpen(false);
      opener.current?.focus();
    },
    invalid: tried ? found : { desc: false, amount: false },
    error: create.error,
  };
}

function Field({ id, label, children }: { id: string; label: string; children: ReactNode }) {
  return (
    <div className="fin-field">
      <label htmlFor={id}>{label}</label>
      {children}
    </div>
  );
}

interface CheckedFieldProps {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  /** Why the value is refused. */
  error: string | null;
  placeholder: string;
  inputMode?: "decimal";
  className?: string;
}

function CheckedField({ id, label, error, onChange, ...input }: CheckedFieldProps) {
  return (
    <Field id={id} label={label}>
      <input
        {...input}
        id={id}
        type="text"
        aria-invalid={error !== null}
        aria-describedby={error === null ? undefined : `${id}-error`}
        onChange={(e) => onChange(e.target.value)}
      />
      {error !== null && (
        <span id={`${id}-error`} className="fin-hint fin-bad">
          {error}
        </span>
      )}
    </Field>
  );
}

function TextFields({ draft, change, invalid }: Pick<AddBooking, "draft" | "change" | "invalid">) {
  const t = useTexts(TEXTS);
  return (
    <>
      <Field id="buch-date" label={t.date}>
        <input
          id="buch-date"
          type="date"
          value={draft.date}
          onChange={(e) => change({ date: e.target.value })}
        />
      </Field>
      <CheckedField
        id="buch-desc"
        label={t.description}
        placeholder={t.descriptionHint}
        value={draft.desc}
        onChange={(desc) => change({ desc })}
        error={invalid.desc ? t.descriptionMissing : null}
      />
      <CheckedField
        id="buch-amount"
        label={t.amount}
        placeholder="0,00"
        inputMode="decimal"
        className="fin-amount"
        value={draft.amount}
        onChange={(amount) => change({ amount })}
        error={invalid.amount ? t.amountInvalid : null}
      />
    </>
  );
}

function ChoiceFields({
  draft,
  change,
  cats,
}: Pick<AddBooking, "draft" | "change"> & { cats: Category[] }) {
  const t = useTexts(TEXTS);
  return (
    <>
      <Field id="buch-cat" label={t.category}>
        <select id="buch-cat" value={draft.cat} onChange={(e) => change({ cat: e.target.value })}>
          {cats.map((cat) => (
            <option key={cat.id} value={cat.id}>
              {cat.label}
            </option>
          ))}
        </select>
      </Field>
      <Field id="buch-type" label={t.entryType}>
        <select
          id="buch-type"
          value={draft.type}
          onChange={(e) => change({ type: e.target.value === "income" ? "income" : "expense" })}
        >
          <option value="expense">{t.expense}</option>
          <option value="income">{t.income}</option>
        </select>
      </Field>
    </>
  );
}

export function BookingAddForm({ entry, cats }: { entry: AddBooking; cats: Category[] }) {
  const t = useTexts(TEXTS);
  const problem = useProblem();
  const form = useRef<HTMLFormElement>(null);
  const submit = (event: FormEvent) => {
    event.preventDefault();
    flushSync(entry.save);
    form.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
  };
  return (
    <Card title={t.newEntry}>
      <Alert messages={entry.error ? [`${t.saveFailed}: ${problem(entry.error)}`] : []} />
      <form ref={form} className="fin-form" onSubmit={submit}>
        <TextFields draft={entry.draft} change={entry.change} invalid={entry.invalid} />
        <ChoiceFields draft={entry.draft} change={entry.change} cats={cats} />
        <div className="fin-toolbar">
          <Btn type="submit">{t.createEntry}</Btn>
          <Btn variant="ghost" onClick={entry.cancel}>
            {t.cancel}
          </Btn>
        </div>
      </form>
    </Card>
  );
}
