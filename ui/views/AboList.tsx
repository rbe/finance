import { Card } from "@rbe/orgme-ui";
import type { ReactNode } from "react";
import type { Category, RecurringItem, RecurringRule } from "../../shared/kernel/types.ts";
import type { AboHandlers } from "./AboActions.tsx";
import { AboRow } from "./AboRow.tsx";

/** What all lists of the page share. */
export interface AboListContext {
  cats: Category[];
  rules: RecurringRule[];
  expanded: ReadonlySet<string>;
  onToggle: (key: string) => void;
  on: AboHandlers;
}

interface AboListProps {
  title: string;
  hint?: ReactNode;
  direction?: RecurringRule["direction"];
  items: RecurringItem[];
  context: AboListContext;
  className?: string;
  /** Shown when the list has no entry. */
  empty?: ReactNode;
}

export function AboList(props: AboListProps) {
  const { title, hint, direction = "expense", items, context, className, empty } = props;
  const { cats, rules, expanded, onToggle, on } = context;
  const hasRule = (key: string) =>
    rules.some((rule) => rule.match.descKey === key && rule.direction === direction);
  return (
    <Card title={title} className={className}>
      {hint && <p className="fin-hint">{hint}</p>}
      {items.length === 0 && empty}
      <ul className="fin-rows fin-abo-list">
        {items.map((item) => (
          <AboRow
            key={item.key}
            item={item}
            cats={cats}
            direction={direction}
            hasRule={hasRule(item.key)}
            expanded={expanded.has(item.key)}
            onToggle={onToggle}
            on={on}
          />
        ))}
      </ul>
    </Card>
  );
}
