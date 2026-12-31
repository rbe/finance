import { Badge } from "@rbe/orgme-ui";
import { useState } from "react";
import { weekdayOfKey } from "../../shared/kernel/dateKey.ts";
import { fmtCents, fmtDate } from "../../shared/kernel/format.ts";
import type { Category, TransactionGroup, TxRow } from "../../shared/kernel/types.ts";
import { CategoryIcon } from "../components/CategoryIcon.tsx";
import { ExpandableRow } from "../components/ExpandableRow.tsx";
import { TransactionDetail } from "../components/TransactionDetail.tsx";
import { useTexts } from "../language.ts";
import { usePaymentMethodName } from "../lib/paymentMethods.ts";
import { DeleteButton, useArmed, type DeleteBooking } from "./BookingDelete.tsx";
import { TEXTS } from "./BookingList.texts.ts";

interface BookingListProps {
  groups: TransactionGroup[];
  cats: Category[];
  deletion: DeleteBooking;
  /** Say which rows count in no total. */
  markNeutral?: boolean;
  /** Makes the category icon a button. */
  onRecategorize?: (row: TxRow) => void;
}

function useExpandedRows() {
  const [ids, setIds] = useState<ReadonlySet<string>>(new Set());
  const toggle = (id: string) =>
    setIds((previous) => {
      const next = new Set(previous);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  return { ids, toggle };
}

export const signClass = (cents: number) => (cents >= 0 ? "fin-ok" : "fin-bad");

function DayHead({ group }: { group: TransactionGroup }) {
  const { weekdays } = useTexts(TEXTS);
  const label = weekdays
    ? `${weekdays[weekdayOfKey(group.date)]} ${fmtDate(group.date)}`
    : group.dayLabel;
  return (
    <h3 className="fin-buch-day">
      <span>{label}</span>
      <span className={`fin-num ${signClass(group.daySumCents)}`}>
        {fmtCents(group.daySumCents, true)}
      </span>
    </h3>
  );
}

interface RowLeadProps {
  row: TxRow;
  cats: Category[];
  onRecategorize?: (row: TxRow) => void;
}

function RowLead({ row, cats, onRecategorize }: RowLeadProps) {
  const t = useTexts(TEXTS);
  const icon = <CategoryIcon cat={row.cat} cats={cats} />;
  if (!onRecategorize) return icon;
  return (
    <button
      type="button"
      className="fin-buch-icon"
      aria-label={t.changeCategory(row.desc)}
      title={t.changeCategoryTitle}
      onClick={() => onRecategorize(row)}
    >
      {icon}
    </button>
  );
}

function amountClass(row: TxRow, neutral: boolean): string {
  if (neutral) return "fin-buch-neutral";
  return row.amountCents > 0 ? "fin-ok" : "fin-bad";
}

function RowContent({ row, neutral }: { row: TxRow; neutral: boolean }) {
  const t = useTexts(TEXTS);
  const methodName = usePaymentMethodName();
  return (
    <>
      {row._payMethod && <Badge>{methodName(row._payMethod)}</Badge>}
      {neutral && <Badge tone="outline-bad">{t.neutral}</Badge>}
      <span className="fin-row-main">{row.desc}</span>
      <span className={`fin-num fin-buch-amount ${amountClass(row, neutral)}`}>
        {fmtCents(row.amountCents, true)}
      </span>
    </>
  );
}

export function BookingList(props: BookingListProps) {
  const { groups, cats, deletion, markNeutral = false, onRecategorize } = props;
  const t = useTexts(TEXTS);
  const expanded = useExpandedRows();
  const [armed, setArmed] = useArmed();
  const askToDelete = (row: TxRow) => {
    if (armed !== row.txId) return setArmed(row.txId);
    setArmed(null);
    deletion.remove(row);
  };

  return groups.map((group) => (
    <div key={group.date}>
      <DayHead group={group} />
      <ul className="fin-rows">
        {group.transactions.map((row) => {
          const open = expanded.ids.has(row.txId);
          const neutral = markNeutral && Boolean(row.neutral);
          const label = neutral ? t.detailsNeutral : t.details;
          return (
            <ExpandableRow
              key={row.txId}
              expanded={open}
              onToggle={() => expanded.toggle(row.txId)}
              label={label(row.desc, fmtCents(row.amountCents, true), open)}
              lead={<RowLead row={row} cats={cats} onRecategorize={onRecategorize} />}
              actions={
                <DeleteButton
                  rowId={row.txId}
                  name={row.desc}
                  armed={armed === row.txId}
                  disabled={deletion.pendingId === row.txId}
                  onClick={() => askToDelete(row)}
                />
              }
              detail={<TransactionDetail tx={row} />}
            >
              <RowContent row={row} neutral={neutral} />
            </ExpandableRow>
          );
        })}
      </ul>
    </div>
  ));
}
