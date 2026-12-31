import { ArrowRight, Bell, BellOff, EyeOff, Pin, Tag } from "lucide-react";
import type { ReactNode } from "react";
import type { RecurringItem, RecurringRule } from "../../shared/kernel/types.ts";
import { useTexts } from "../language.ts";
import { TEXTS } from "./Abos.texts.ts";

/** What the owner can do with one series. */
export interface AboHandlers {
  ignore: (item: RecurringItem) => void;
  categorize: (item: RecurringItem) => void;
  remind: (item: RecurringItem) => void;
  clearReminder: (item: RecurringItem) => void;
  showInBook: (item: RecurringItem) => void;
  editRule: (item: RecurringItem, direction: RecurringRule["direction"]) => void;
}

interface ActionProps {
  item: RecurringItem;
  label: string;
  on?: boolean;
  onClick: () => void;
  children: ReactNode;
}

function Action({ item, label, on = false, onClick, children }: ActionProps) {
  const t = useTexts(TEXTS);
  return (
    <button
      type="button"
      className={`ui-btn ui-btn--secondary ui-btn--sm${on ? " fin-abo-action--on" : ""}`}
      title={label}
      aria-label={t.forItem(label, item.desc)}
      onClick={onClick}
    >
      {children}
    </button>
  );
}

function ReminderAction({ item, on }: { item: RecurringItem; on: AboHandlers }) {
  const t = useTexts(TEXTS);
  const set = Boolean(item.reminder);
  const Icon = set ? BellOff : Bell;
  return (
    <Action
      item={item}
      label={set ? t.clearReminder : t.setReminder}
      on={set}
      onClick={() => (set ? on.clearReminder(item) : on.remind(item))}
    >
      <Icon size={14} aria-hidden="true" />
    </Action>
  );
}

interface AboActionsProps {
  item: RecurringItem;
  direction: RecurringRule["direction"];
  hasRule: boolean;
  on: AboHandlers;
}

export function AboActions({ item, direction, hasRule, on }: AboActionsProps) {
  const t = useTexts(TEXTS);
  return (
    <span className="fin-abo-actions">
      {/* A salary has nothing to cancel. */}
      {direction === "expense" && <ReminderAction item={item} on={on} />}
      <Action item={item} label={t.categorizeAll} onClick={() => on.categorize(item)}>
        <Tag size={14} aria-hidden="true" />
      </Action>
      <Action item={item} label={t.showInBook} onClick={() => on.showInBook(item)}>
        <ArrowRight size={14} aria-hidden="true" />
      </Action>
      <Action
        item={item}
        label={hasRule ? t.editRule[direction] : t.createRule[direction]}
        on={hasRule}
        onClick={() => on.editRule(item, direction)}
      >
        <Pin size={14} aria-hidden="true" />
      </Action>
      <Action item={item} label={t.ignore} onClick={() => on.ignore(item)}>
        <EyeOff size={14} aria-hidden="true" />
      </Action>
    </span>
  );
}
