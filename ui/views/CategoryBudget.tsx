import { useState, type KeyboardEvent } from "react";
import { fmtCents } from "../../shared/kernel/format.ts";
import { centsToGermanInput, parseGermanAmountToCents } from "../../shared/kernel/money.ts";
import type { Category, DashboardStats } from "../../shared/kernel/types.ts";
import { useTexts } from "../language.ts";
import { TEXTS } from "./Einstellungen.texts.ts";

type BudgetStatus = DashboardStats["budgetStatus"][number];

function BudgetField({
  cat,
  onSave,
  onClose,
}: {
  cat: Category;
  onSave: (cents: number) => void;
  onClose: () => void;
}) {
  const t = useTexts(TEXTS);
  const [text, setText] = useState(() => centsToGermanInput(cat.budgetCents));
  function commit() {
    const cents = parseGermanAmountToCents(text);
    if (cents !== null && cents >= 0) onSave(cents);
    onClose();
  }
  function onKeyDown(event: KeyboardEvent) {
    if (event.key === "Enter") commit();
    if (event.key === "Escape") onClose();
  }
  return (
    <input
      className="fin-amount fin-settings-budget-field"
      inputMode="decimal"
      value={text}
      aria-label={t.budgetInput(cat.label)}
      autoFocus
      onChange={(event) => setText(event.target.value)}
      onBlur={commit}
      onKeyDown={onKeyDown}
    />
  );
}

function BudgetAmount({ cat, onSave }: { cat: Category; onSave: (cents: number) => void }) {
  const t = useTexts(TEXTS);
  const [editing, setEditing] = useState(false);
  if (editing) return <BudgetField cat={cat} onSave={onSave} onClose={() => setEditing(false)} />;
  return (
    <button
      type="button"
      className="ui-btn ui-btn--ghost ui-btn--sm fin-num"
      title={t.editBudgetHint}
      aria-label={t.editBudget(cat.label, fmtCents(cat.budgetCents))}
      onClick={() => setEditing(true)}
    >
      {fmtCents(cat.budgetCents)}
      {t.perMonthShort}
    </button>
  );
}

interface CategoryBudgetProps {
  cat: Category;
  /** The spending of the newest month against the budget, as the server computes it. */
  status: BudgetStatus | undefined;
  onSave: (cents: number) => void;
}

export function CategoryBudget({ cat, status, onSave }: CategoryBudgetProps) {
  const t = useTexts(TEXTS);
  const over = status?.over ?? false;
  return (
    <div className="fin-settings-budget">
      <div className="fin-track" aria-hidden="true">
        <div
          className={over ? "fin-track-fill fin-track-fill--over" : "fin-track-fill"}
          style={{ width: `${status?.pct ?? 0}%`, ...(over ? {} : { background: cat.color }) }}
        />
      </div>
      {cat.neutral ? (
        <span className="fin-hint">{t.notCounted}</span>
      ) : (
        <BudgetAmount cat={cat} onSave={onSave} />
      )}
      {over && <span className="fin-hint fin-bad">{t.overBudget}</span>}
    </div>
  );
}
