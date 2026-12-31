import { Btn, Card } from "@rbe/orgme-ui";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState, type FormEvent, type ReactNode } from "react";
import { localDateKey } from "../../shared/kernel/dateKey.ts";
import type { Category } from "../../shared/kernel/types.ts";
import { Alert } from "../components/Alert.tsx";
import { AmountInput } from "../components/AmountInput.tsx";
import { useTexts } from "../language.ts";
import { useProblem } from "../lib/http.ts";
import { invalidateLedgerData, useLedgerApi } from "../lib/ledgerApi.ts";
import { TEXTS } from "./Haushaltsbuch.texts.ts";

interface BookingDraft {
  date: string;
  desc: string;
  /** Integer cents (ADR-0016); `null` while the field is empty or unreadable. */
  amountCents: number | null;
  cat: string;
  type: "expense" | "income";
}

/** Built at each call, because the date must be today and not the day the tab opened. */
function emptyDraft(): BookingDraft {
  return { date: localDateKey(), desc: "", amountCents: null, cat: "food", type: "expense" };
}

function useCreateBooking(onDone: () => void) {
  const api = useLedgerApi();
  const queryClient = useQueryClient();
  return useMutation({
    meta: { errorHandledLocally: true },
    mutationFn: async (draft: BookingDraft) => {
      const size = Math.abs(draft.amountCents ?? 0);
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

export interface AddBooking {
  open: boolean;
  toggle: () => void;
  draft: BookingDraft;
  change: (patch: Partial<BookingDraft>) => void;
  save: () => void;
  error: Error | null;
}

/** The new entry. The page keeps it, so that closing the form loses nothing. */
export function useAddBooking(cats: Category[]): AddBooking {
  const [open, setOpen] = useState(false);
  const [typed, setDraft] = useState(emptyDraft);
  const create = useCreateBooking(() => {
    setDraft(emptyDraft());
    setOpen(false);
  });
  const known = cats.some(({ id }) => id === typed.cat);
  const draft = { ...typed, cat: known ? typed.cat : (cats[0]?.id ?? "") };
  return {
    open,
    toggle: () => setOpen((value) => !value),
    draft,
    change: (patch) => setDraft((previous) => ({ ...previous, ...patch })),
    save: () => {
      if (draft.desc && draft.amountCents !== null) create.mutate(draft);
    },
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

function TextFields({ draft, change }: Pick<AddBooking, "draft" | "change">) {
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
      <Field id="buch-desc" label={t.description}>
        <input
          id="buch-desc"
          type="text"
          placeholder={t.descriptionHint}
          value={draft.desc}
          onChange={(e) => change({ desc: e.target.value })}
        />
      </Field>
      <Field id="buch-amount" label={t.amount}>
        <AmountInput
          id="buch-amount"
          valueCents={draft.amountCents ?? 0}
          onChangeCents={(amountCents) => change({ amountCents })}
        />
      </Field>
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
  const submit = (event: FormEvent) => {
    event.preventDefault();
    entry.save();
  };
  return (
    <Card title={t.newEntry}>
      <Alert messages={entry.error ? [`${t.saveFailed}: ${problem(entry.error)}`] : []} />
      <form className="fin-form" onSubmit={submit}>
        <TextFields draft={entry.draft} change={entry.change} />
        <ChoiceFields draft={entry.draft} change={entry.change} cats={cats} />
        <div>
          <Btn type="submit">{t.save}</Btn>
        </div>
      </form>
    </Card>
  );
}
