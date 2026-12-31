import { Btn, Card, PageHead } from "@rbe/orgme-ui";
import { ArrowLeft, Trash2 } from "lucide-react";
import { useId, useState } from "react";
import type { Category } from "../../shared/kernel/types.ts";
import { FALLBACK_CAT_ID } from "../../shared/ledger/categorize.ts";
import { AmountInput } from "../components/AmountInput.tsx";
import { useTexts } from "../language.ts";
import { TEXTS } from "./Einstellungen.texts.ts";
import { CategoryKeywords } from "./CategoryKeywords.tsx";
import { ColorPicker, IconPicker } from "./CategoryLooks.tsx";
import { addKeyword, removeKeyword } from "./CategoryRules.ts";
import type { CategoryWrites } from "./CategoryWrites.ts";

/** A category in the editor. `budgetCents` is `null` while the field is no amount. */
type Draft = Omit<Category, "budgetCents"> & { budgetCents: number | null };
type Change = (patch: Partial<Draft>) => void;

/** `neutral` is stored only when set, so an untouched category keeps its stored shape. */
function categoryOf(draft: Draft): Category | null {
  const { neutral, budgetCents, ...rest } = draft;
  if (!draft.label || budgetCents === null || budgetCents < 0) return null;
  return { ...rest, budgetCents, ...(neutral ? { neutral: true } : {}) };
}

function NameAndBudget({ draft, change }: { draft: Draft; change: Change }) {
  const t = useTexts(TEXTS);
  const id = useId();
  return (
    <div className="fin-settings-fields">
      <div className="fin-field">
        <label htmlFor={`${id}-name`}>{t.name}</label>
        <input
          id={`${id}-name`}
          value={draft.label}
          placeholder={t.nameExample}
          onChange={(event) => change({ label: event.target.value })}
        />
      </div>
      {/* A neutral category has no budget (ADR-0019). */}
      {!draft.neutral && (
        <div className="fin-field">
          <label htmlFor={`${id}-budget`}>{t.budget}</label>
          <AmountInput
            id={`${id}-budget`}
            valueCents={draft.budgetCents ?? 0}
            onChangeCents={(budgetCents) => change({ budgetCents })}
          />
        </div>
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
}

export function CategoryForm({ initial, isNew, writes, onClose }: CategoryFormProps) {
  const t = useTexts(TEXTS);
  const [draft, setDraft] = useState<Draft>(initial);
  const change: Change = (patch) => setDraft((before) => ({ ...before, ...patch }));

  function save() {
    const cat = categoryOf(draft);
    if (!cat) return;
    if (isNew) writes.addCategory(cat);
    else writes.updateCategory(cat);
    onClose();
  }

  function remove() {
    if (!window.confirm(t.confirmDelete(initial.label))) return;
    if (writes.deleteCategory(initial.id)) onClose();
  }

  return (
    <>
      <PageHead title={isNew ? t.newTitle : t.editTitle}>
        <Btn variant="ghost" size="sm" onClick={onClose}>
          <ArrowLeft size={16} aria-hidden="true" /> {t.back}
        </Btn>
      </PageHead>
      <Card>
        <NameAndBudget draft={draft} change={change} />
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
