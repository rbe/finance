import { Btn, Card, PageHead } from "@rbe/orgme-ui";
import { ArrowLeft, Trash2 } from "lucide-react";
import { useId, useRef, useState, type RefObject } from "react";
import { flushSync } from "react-dom";
import { centsToGermanInput, parseGermanAmountToCents } from "../../shared/kernel/money.ts";
import type { Category } from "../../shared/kernel/types.ts";
import { FALLBACK_CAT_ID } from "../../shared/ledger/categorize.ts";
import { useTexts } from "../language.ts";
import { TEXTS } from "./Einstellungen.texts.ts";
import { CategoryKeywords } from "./CategoryKeywords.tsx";
import { ColorPicker, IconPicker } from "./CategoryLooks.tsx";
import { addKeyword, removeKeyword } from "./CategoryRules.ts";
import type { CategoryWrites } from "./CategoryWrites.ts";

/** A category in the editor. `budgetCents` is `null` while the field is no amount. */
type Draft = Omit<Category, "budgetCents"> & { budgetText: string; budgetCents: number | null };
type Change = (patch: Partial<Draft>) => void;

interface Invalid {
  name: boolean;
  budget: boolean;
}

function draftOf(cat: Category): Draft {
  const budgetText = cat.budgetCents === 0 ? "" : centsToGermanInput(cat.budgetCents);
  return { ...cat, budgetText };
}

const badBudget = (cents: number | null) => cents === null || cents < 0;

/** A neutral category hides the budget field, so the field cannot be wrong. */
function invalidOf({ label, neutral, budgetCents }: Draft): Invalid {
  return { name: !label.trim(), budget: !neutral && badBudget(budgetCents) };
}

/** `neutral` is stored only when set, so an untouched category keeps its stored shape. */
function categoryOf(draft: Draft, stored: Category): Category {
  const { neutral, budgetCents, budgetText: _typed, ...rest } = draft;
  const budget = budgetCents === null || budgetCents < 0 ? stored.budgetCents : budgetCents;
  return { ...rest, budgetCents: budget, ...(neutral ? { neutral: true } : {}) };
}

interface TextFieldProps {
  label: string;
  value: string;
  onChange: (value: string) => void;
  /** Why the value is refused. */
  error: string | null;
  inputRef: RefObject<HTMLInputElement | null>;
  placeholder: string;
  autoFocus?: boolean;
  inputMode?: "decimal";
  className?: string;
}

function TextField({ label, error, inputRef, onChange, ...input }: TextFieldProps) {
  const id = useId();
  return (
    <div className="fin-field">
      <label htmlFor={id}>{label}</label>
      <input
        {...input}
        id={id}
        ref={inputRef}
        aria-invalid={error !== null}
        aria-describedby={error === null ? undefined : `${id}-error`}
        onChange={(event) => onChange(event.target.value)}
      />
      {error !== null && (
        <span id={`${id}-error`} className="fin-hint fin-bad">
          {error}
        </span>
      )}
    </div>
  );
}

interface NameAndBudgetProps {
  draft: Draft;
  change: Change;
  invalid: Invalid;
  nameRef: RefObject<HTMLInputElement | null>;
  budgetRef: RefObject<HTMLInputElement | null>;
}

function NameAndBudget({ draft, change, invalid, nameRef, budgetRef }: NameAndBudgetProps) {
  const t = useTexts(TEXTS);
  return (
    <div className="fin-settings-fields">
      <TextField
        label={t.name}
        inputRef={nameRef}
        autoFocus
        value={draft.label}
        placeholder={t.nameExample}
        onChange={(label) => change({ label })}
        error={invalid.name ? t.nameMissing : null}
      />
      {/* A neutral category has no budget (ADR-0019). */}
      {!draft.neutral && (
        <TextField
          label={t.budget}
          inputRef={budgetRef}
          inputMode="decimal"
          className="fin-amount"
          placeholder="0,00"
          value={draft.budgetText}
          onChange={(budgetText) =>
            change({ budgetText, budgetCents: parseGermanAmountToCents(budgetText) })
          }
          error={invalid.budget ? t.budgetInvalid : null}
        />
      )}
    </div>
  );
}

function NeutralSwitch({ draft, change }: { draft: Draft; change: Change }) {
  const t = useTexts(TEXTS);
  const hint = useId();
  return (
    <div>
      <label className="fin-inline">
        <input
          type="checkbox"
          checked={draft.neutral === true}
          aria-describedby={hint}
          onChange={(event) => change({ neutral: event.target.checked })}
        />
        {t.neutral}
      </label>
      <p id={hint} className="fin-hint">
        {t.neutralHint}
      </p>
    </div>
  );
}

/** The keywords of a stored category. Each change is saved at once. */
function DraftKeywords({ draft, writes }: { draft: Draft; writes: CategoryWrites }) {
  const t = useTexts(TEXTS);
  const rule = writes.rules.find(({ cat }) => cat === draft.id);
  if (!rule) return null;
  return (
    <fieldset className="fin-settings-set">
      <legend>{t.keywords}</legend>
      <CategoryKeywords
        name={draft.label}
        keywords={rule.kw}
        onAdd={(keyword) => writes.saveRules(addKeyword(writes.rules, draft.id, keyword))}
        onRemove={(index) => writes.saveRules(removeKeyword(writes.rules, draft.id, index))}
      />
    </fieldset>
  );
}

interface CategoryFormProps {
  /** The stored category, or the defaults of a new one. */
  initial: Category;
  isNew: boolean;
  writes: CategoryWrites;
  onClose: () => void;
  /** Closes the editor after the category is deleted. */
  onDeleted: () => void;
}

export function CategoryForm({ initial, isNew, writes, onClose, onDeleted }: CategoryFormProps) {
  const t = useTexts(TEXTS);
  const [draft, setDraft] = useState(() => draftOf(initial));
  const [tried, setTried] = useState(false);
  const nameRef = useRef<HTMLInputElement>(null);
  const budgetRef = useRef<HTMLInputElement>(null);
  const found = invalidOf(draft);
  const change: Change = (patch) => setDraft((before) => ({ ...before, ...patch }));

  function save() {
    if (found.name || found.budget) {
      flushSync(() => setTried(true));
      (found.name ? nameRef : budgetRef).current?.focus();
      return;
    }
    const cat = categoryOf(draft, initial);
    if (isNew) writes.addCategory(cat);
    else writes.updateCategory(cat);
    onClose();
  }

  function remove() {
    if (!window.confirm(t.confirmDelete(initial.label))) return;
    if (writes.deleteCategory(initial.id)) onDeleted();
  }

  return (
    <>
      <PageHead title={isNew ? t.newTitle : t.editTitle}>
        <Btn variant="ghost" size="sm" onClick={onClose}>
          <ArrowLeft size={16} aria-hidden="true" /> {t.back}
        </Btn>
      </PageHead>
      <Card>
        <NameAndBudget
          draft={draft}
          change={change}
          invalid={tried ? found : { name: false, budget: false }}
          nameRef={nameRef}
          budgetRef={budgetRef}
        />
        {/* Every unmatched row falls back to this one; neutral would drop them all. */}
        {draft.id !== FALLBACK_CAT_ID && <NeutralSwitch draft={draft} change={change} />}
        <IconPicker value={draft.icon} onChange={(icon) => change({ icon })} />
        <ColorPicker value={draft.color} onChange={(color) => change({ color })} />
        <DraftKeywords draft={draft} writes={writes} />
        <div className="fin-toolbar">
          <Btn onClick={save}>{t.save}</Btn>
          <Btn variant="ghost" onClick={onClose}>
            {t.cancel}
          </Btn>
          {!isNew && initial.id !== FALLBACK_CAT_ID && (
            <Btn
              variant="secondary"
              className="fin-settings-delete"
              aria-label={t.deleteNamed(initial.label)}
              onClick={remove}
            >
              <Trash2 size={14} aria-hidden="true" /> {t.delete}
            </Btn>
          )}
        </div>
      </Card>
    </>
  );
}
