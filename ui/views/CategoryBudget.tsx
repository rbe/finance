import { useId, useRef, useState, type KeyboardEvent } from "react";
import { flushSync } from "react-dom";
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
  /** `true` when the keyboard ended the edit, so the focus goes back. */
  onClose: (byKey: boolean) => void;
}) {
  const t = useTexts(TEXTS);
  const error = useId();
  const [text, setText] = useState(() => centsToGermanInput(cat.budgetCents));
  const [refused, setRefused] = useState(false);
  function commit(byKey: boolean) {
    const cents = parseGermanAmountToCents(text);
    if (cents === null || cents < 0) return setRefused(true);
    onSave(cents);
    onClose(byKey);
  }
  function onKeyDown(event: KeyboardEvent) {
    if (event.key !== "Enter" && event.key !== "Escape") return;
    // Without this, Enter also presses the button that takes the focus.
    event.preventDefault();
    if (event.key === "Enter") commit(true);
    else onClose(true);
  }
  return (
    <>
      <input
        className="fin-amount fin-settings-budget-field"
        inputMode="decimal"
        value={text}
        aria-label={t.budgetInput(cat.label)}
        aria-invalid={refused}
        aria-describedby={refused ? error : undefined}
        autoFocus
        onChange={(event) => {
          setText(event.target.value);
          setRefused(false);
        }}
        onBlur={() => commit(false)}
        onKeyDown={onKeyDown}
      />
      {refused && (
        <span id={error} className="fin-hint fin-bad" role="alert">
          {t.budgetInvalid}
        </span>
      )}
    </>
  );
}

function BudgetAmount({ cat, onSave }: { cat: Category; onSave: (cents: number) => void }) {
  const t = useTexts(TEXTS);
  const [editing, setEditing] = useState(false);
  const opener = useRef<HTMLButtonElement>(null);
  function close(byKey: boolean) {
    if (!byKey) return setEditing(false);
    flushSync(() => setEditing(false));
    opener.current?.focus();
  }
  if (editing) return <BudgetField cat={cat} onSave={onSave} onClose={close} />;
  return (
    <button
      type="button"
      ref={opener}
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
