import { useId, type ReactNode } from "react";
import type { Category, RecurringRule } from "../../shared/kernel/types.ts";
import { useTexts } from "../language.ts";
import type { NumberField, TypedNumbers } from "./AboRuleNumbers.ts";
import { TEXTS } from "./Abos.texts.ts";

export interface RuleFieldsProps {
  draft: RecurringRule;
  onChange: (draft: RecurringRule) => void;
}

/**
 * The draft with a change in the fields that match a booking. JSON drops
 * `undefined`, so an emptied field goes as "" or `false`, and the server removes it.
 */
function withMatch(draft: RecurringRule, match: Partial<RecurringRule["match"]>): RecurringRule {
  return { ...draft, match: { ...draft.match, ...match } };
}

interface ControlProps {
  id: string;
  "aria-invalid": boolean | undefined;
  "aria-describedby": string | undefined;
}

interface FieldProps {
  label: string;
  /** Why the typed value cannot be saved. */
  error?: string;
  children: (control: ControlProps) => ReactNode;
}

function Field({ label, error, children }: FieldProps) {
  const id = useId();
  const errorId = `${id}-error`;
  return (
    <div className="fin-field">
      <label htmlFor={id}>{label}</label>
      {children({
        id,
        "aria-invalid": error ? true : undefined,
        "aria-describedby": error ? errorId : undefined,
      })}
      {error && (
        <p id={errorId} className="fin-hint fin-bad">
          {error}
        </p>
      )}
    </div>
  );
}

export interface NumberFieldsProps {
  typed: TypedNumbers;
  onType: (typed: TypedNumbers) => void;
  invalid: readonly NumberField[];
}

interface NumberInputProps extends NumberFieldsProps {
  field: NumberField;
  label: string;
  inputMode?: "decimal" | "numeric";
  disabled?: boolean;
}

/** A text field, because a number field drops a comma and half-typed input. */
function NumberInput(props: NumberInputProps) {
  const { field, label, typed, onType, invalid, inputMode = "decimal", disabled } = props;
  const t = useTexts(TEXTS);
  return (
    <Field label={label} error={invalid.includes(field) ? t.invalid[field] : undefined}>
      {(control) => (
        <input
          {...control}
          name={field}
          type="text"
          inputMode={inputMode}
          disabled={disabled}
          value={typed[field]}
          onChange={(e) => onType({ ...typed, [field]: e.target.value })}
        />
      )}
    </Field>
  );
}

function NameAndAmount({ draft, onChange, ...numbers }: RuleFieldsProps & NumberFieldsProps) {
  const t = useTexts(TEXTS);
  return (
    <>
      <Field label={t.name}>
        {(control) => (
          <input
            {...control}
            type="text"
            value={draft.label}
            onChange={(e) => onChange({ ...draft, label: e.target.value })}
          />
        )}
      </Field>
      <NumberInput {...numbers} field="expectedAmount" label={t.expectedAmount} />
    </>
  );
}

function ScheduleNumbers({ weekly, ...numbers }: NumberFieldsProps & { weekly: boolean }) {
  const t = useTexts(TEXTS);
  return (
    <>
      <NumberInput {...numbers} field="amountTolerance" label={t.amountTolerance} />
      <NumberInput {...numbers} field="dateTolerance" label={t.dateTolerance} />
      <NumberInput
        {...numbers}
        field="dayOfMonth"
        label={t.dayOfMonth}
        inputMode="numeric"
        disabled={weekly}
      />
    </>
  );
}

function Assignment({ draft, onChange, cats }: RuleFieldsProps & { cats: Category[] }) {
  const t = useTexts(TEXTS);
  return (
    <>
      <Field label={t.category}>
        {(control) => (
          <select
            {...control}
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
        {(control) => (
          <select
            {...control}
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
      {(control) => (
        <input
          {...control}
          type="text"
          placeholder={t.optional}
          value={draft.match.counterpartyIban ?? ""}
          onChange={(e) => onChange(withMatch(draft, { counterpartyIban: e.target.value }))}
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
        onChange={(on) => onChange(withMatch(draft, { amountIsPeriodSum: on }))}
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

type AboRuleFieldsProps = RuleFieldsProps & NumberFieldsProps & { cats: Category[] };

export function AboRuleFields({ draft, onChange, cats, ...numbers }: AboRuleFieldsProps) {
  return (
    <>
      <div className="fin-abo-fields">
        <NameAndAmount draft={draft} onChange={onChange} {...numbers} />
        <ScheduleNumbers weekly={draft.schedule.kind === "weekly"} {...numbers} />
        <Assignment draft={draft} onChange={onChange} cats={cats} />
        <CounterpartyIban draft={draft} onChange={onChange} />
      </div>
      <Switches draft={draft} onChange={onChange} />
    </>
  );
}
