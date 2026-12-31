import { Badge } from "@rbe/orgme-ui";
import { Bell, CalendarClock } from "lucide-react";
import { fmtCents, fmtDate } from "../../shared/kernel/format.ts";
import type { Category, RecurringItem, RecurringRule } from "../../shared/kernel/types.ts";
import { ExpandableRow } from "../components/ExpandableRow.tsx";
import { useTexts } from "../language.ts";
import { AboActions, type AboHandlers } from "./AboActions.tsx";
import { AboBookings } from "./AboBookings.tsx";
import { AboCategory } from "./AboCategory.tsx";
import { TEXTS } from "./Abos.texts.ts";

function Facts({ item, category }: { item: RecurringItem; category?: Category }) {
  const t = useTexts(TEXTS);
  return (
    <span className="fin-abo-facts">
      <Badge>{t.freq[item.freq]}</Badge>
      <span>{t.seen(item.count)}</span>
      {item.overdue ? (
        <Badge tone="bad">{t.overdue}</Badge>
      ) : (
        <span>
          {t.next} {fmtDate(item.next)}
        </span>
      )}
      {item.reminder && (
        <Badge tone="warn">
          <Bell size={10} aria-hidden="true" /> {t.reminderOn} {fmtDate(item.reminder)}
        </Badge>
      )}
      {category && <AboCategory category={category} />}
    </span>
  );
}

function Amounts({ item, income }: { item: RecurringItem; income: boolean }) {
  const t = useTexts(TEXTS);
  return (
    <span className="fin-abo-amounts">
      <span className={`fin-num ${income ? "fin-ok" : "fin-bad"}`}>
        {fmtCents(item.periodCents, true)}
        {t.per[item.freq]}
      </span>
      <span className="fin-hint fin-num">
        {fmtCents(item.yearlyCents)}
        {t.perYear}
      </span>
    </span>
  );
}

export interface AboRowProps {
  item: RecurringItem;
  cats: Category[];
  direction: RecurringRule["direction"];
  hasRule: boolean;
  expanded: boolean;
  onToggle: (key: string) => void;
  on: AboHandlers;
}

/** The label of the row button replaces its content, so it repeats the states. */
function useRowLabel(item: RecurringItem, expanded: boolean): string {
  const t = useTexts(TEXTS);
  const amount = `${fmtCents(item.periodCents, true)}${t.per[item.freq]}`;
  const states = [
    (expanded ? t.hide : t.show)(item.desc, amount),
    item.overdue ? t.overdue : `${t.next} ${fmtDate(item.next)}`,
    item.reminder && `${t.reminderOn} ${fmtDate(item.reminder)}`,
  ];
  return states.filter(Boolean).join(", ");
}

/** One series: its name, rhythm, amounts, and actions, with its bookings below. */
export function AboRow(props: AboRowProps) {
  const { item, cats, direction, hasRule, expanded, onToggle, on } = props;
  const label = useRowLabel(item, expanded);
  return (
    <ExpandableRow
      expanded={expanded}
      onToggle={() => onToggle(item.key)}
      label={label}
      lead={<CalendarClock size={18} aria-hidden="true" />}
      actions={<AboActions item={item} direction={direction} hasRule={hasRule} on={on} />}
      detail={<AboBookings item={item} cats={cats} />}
    >
      <span className="fin-row-main">
        <span className="fin-abo-name" data-series={item.key}>
          {item.desc}
        </span>
        <Facts item={item} category={cats.find(({ id }) => id === item.transactions[0]?.cat)} />
      </span>
      <Amounts item={item} income={direction === "income"} />
    </ExpandableRow>
  );
}
