import { useId, type ReactNode } from "react";
import type { Category, RecurringRule } from "../../shared/kernel/types.ts";
import { AmountInput } from "../components/AmountInput.tsx";
import { useTexts } from "../language.ts";
import { TEXTS } from "./Abos.texts.ts";

export interface RuleFieldsProps {
  draft: RecurringRule;
  onChange: (draft: RecurringRule) => void;
}

/** The draft with a change in the fields that match a booking. */
function withMatch(draft: RecurringRule, match: Partial<RecurringRule["match"]>): RecurringRule {
  return { ...draft, match: { ...draft.match, ...match } };
}

function Field({ label, children }: { label: string; children: (id: string) => ReactNode }) {
  const id = useId();
  return (
    <div className="fin-field">
      <label htmlFor={id}>{label}</label>
      {children(id)}
    </div>
  );
}

function NameAndAmount({ draft, onChange }: RuleFieldsProps) {
  const t = useTexts(TEXTS);
  return (
    <>
      <Field label={t.name}>
        {(id) => (
          <input
            id={id}
            type="text"
            value={draft.label}
            onChange={(e) => onChange({ ...draft, label: e.target.value })}
          />
        )}
      </Field>
      <Field label={t.expectedAmount}>
        {(id) => (
          <AmountInput
            id={id}
            valueCents={draft.match.expectedAmountCents}
            onChangeCents={(cents) =>
              onChange(withMatch(draft, { expectedAmountCents: cents ?? 0 }))
            }
          />
        )}
      </Field>
    </>
  );
}

function Tolerances({ draft, onChange }: RuleFieldsProps) {
  const t = useTexts(TEXTS);
  const fields = [
    { key: "amountTolerancePct", label: t.amountTolerance },
    { key: "dateTolerance", label: t.dateTolerance },
  ] as const;
  return fields.map(({ key, label }) => (
    <Field key={key} label={label}>
      {(id) => (
        <input
          id={id}
          type="number"
          value={draft.match[key]}
          onChange={(e) => onChange(withMatch(draft, { [key]: parseFloat(e.target.value) || 0 }))}
        />
      )}
    </Field>
  ));
}

function DayOfMonth({ draft, onChange }: RuleFieldsProps) {
  const t = useTexts(TEXTS);
  const { schedule } = draft;
  function choose(typed: string) {
    if (schedule.kind === "weekly") return;
    const dayOfMonth = Math.min(31, Math.max(1, Number(typed) || 1));
    onChange({ ...draft, schedule: { ...schedule, dayOfMonth } });
  }
  return (
    <Field label={t.dayOfMonth}>
      {(id) => (
        <input
          id={id}
          type="number"
          min="1"
          max="31"
          value={schedule.kind === "weekly" ? 1 : schedule.dayOfMonth}
          disabled={schedule.kind === "weekly"}
          onChange={(e) => choose(e.target.value)}
        />
      )}
    </Field>
  );
}

function Assignment({ draft, onChange, cats }: RuleFieldsProps & { cats: Category[] }) {
  const t = useTexts(TEXTS);
  return (
    <>
      <Field label={t.category}>
        {(id) => (
          <select
            id={id}
            value={draft.defaultCat}
            onChange={(e) => onChange({ ...draft, defaultCat: e.target.value })}
          >
            {cats.map((category) => (
              <option key={category.id} value={category.id}>
                {category.label}
              </option>
            ))}
          </select>
        )}
      </Field>
      <Field label={t.monthPolicy}>
        {(id) => (
          <select
            id={id}
            value={draft.logicalMonthPolicy}
            onChange={(e) =>
              onChange({
                ...draft,
                logicalMonthPolicy: e.target.value as RecurringRule["logicalMonthPolicy"],
              })
            }
          >
            <option value="calendar">{t.calendarMonth}</option>
            <option value="scheduledMonth">{t.scheduledMonth}</option>
            <option value="nearestMonth">{t.nearestMonth}</option>
          </select>
        )}
      </Field>
    </>
  );
}

function CounterpartyIban({ draft, onChange }: RuleFieldsProps) {
  const t = useTexts(TEXTS);
  return (
    <Field label={t.iban}>
      {(id) => (
        <input
          id={id}
          type="text"
          placeholder={t.optional}
          value={draft.match.counterpartyIban ?? ""}
          onChange={(e) =>
            onChange(withMatch(draft, { counterpartyIban: e.target.value || undefined }))
          }
        />
      )}
    </Field>
  );
}

function Switch(props: { label: string; checked: boolean; onChange: (checked: boolean) => void }) {
  return (
    <label className="fin-inline">
      <input
        type="checkbox"
        checked={props.checked}
        onChange={(e) => props.onChange(e.target.checked)}
      />
      {props.label}
    </label>
  );
}

function Switches({ draft, onChange }: RuleFieldsProps) {
  const t = useTexts(TEXTS);
  return (
    <div className="fin-toolbar">
      <Switch
        label={t.deduplicate}
        checked={draft.deduplicateStats}
        onChange={(deduplicateStats) => onChange({ ...draft, deduplicateStats })}
      />
      <Switch
        label={t.periodSum}
        checked={draft.match.amountIsPeriodSum === true}
        onChange={(on) => onChange(withMatch(draft, { amountIsPeriodSum: on || undefined }))}
      />
      <Switch
        label={t.projectFuture}
        checked={draft.projectFuture}
        onChange={(projectFuture) => onChange({ ...draft, projectFuture })}
      />
      <Switch
        label={t.active}
        checked={draft.active}
        onChange={(active) => onChange({ ...draft, active })}
      />
    </div>
  );
}

export function AboRuleFields({ draft, onChange, cats }: RuleFieldsProps & { cats: Category[] }) {
  return (
    <>
      <div className="fin-abo-fields">
        <NameAndAmount draft={draft} onChange={onChange} />
        <Tolerances draft={draft} onChange={onChange} />
        <DayOfMonth draft={draft} onChange={onChange} />
        <Assignment draft={draft} onChange={onChange} cats={cats} />
        <CounterpartyIban draft={draft} onChange={onChange} />
      </div>
      <Switches draft={draft} onChange={onChange} />
    </>
  );
}
