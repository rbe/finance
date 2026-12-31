import { Badge, Card, ChipGroup, EmptyState, PageHead } from "@rbe/orgme-ui";
import { useQuery } from "@tanstack/react-query";
import { useRef, useState, type CSSProperties } from "react";
import { fmtCents, fmtDate } from "../../shared/kernel/format.ts";
import type { Category, TransactionsStats, TxRow } from "../../shared/kernel/types.ts";
import { Alert } from "../components/Alert.tsx";
import { CategoriesFailed } from "../components/CategoriesFailed.tsx";
import { Loaded } from "../components/Loaded.tsx";
import { MonthPicker } from "../components/MonthPicker.tsx";
import { NeutralLine } from "../components/NeutralLine.tsx";
import { useTexts } from "../language.ts";
import { ledgerKeys, useLedgerApi, type TransactionFilters } from "../lib/ledgerApi.ts";
import { useCats } from "../lib/ledgerQueries.ts";
import { useMonthFilter } from "../lib/monthFilter.ts";
import { useMonthNames } from "../lib/monthNames.ts";
import { links } from "../lib/links.ts";
import { BookingAddForm, useAddBooking } from "./BookingAddForm.tsx";
import { BookingCategoryDialog } from "./BookingCategoryDialog.tsx";
import { useDeleteBooking, useFocusAfterDelete, type DeleteBooking } from "./BookingDelete.tsx";
import { BookingList, signClass } from "./BookingList.tsx";
import { TEXTS } from "./Haushaltsbuch.texts.ts";
import "./bookings.css";

type TypeFilter = TransactionFilters["type"];
type Filters = Omit<TransactionFilters, "month">;

const TYPES: TypeFilter[] = ["all", "income", "expense"];

interface FilterBarProps {
  filters: Filters;
  onChange: (patch: Partial<Filters>) => void;
  cats: Category[];
}

function FilterBar({ filters, onChange, cats }: FilterBarProps) {
  const t = useTexts(TEXTS);
  return (
    <>
      <ChipGroup
        label={t.type}
        value={filters.type}
        options={TYPES.map((value) => ({ value, label: t.types[value] }))}
        onChange={(type) => onChange({ type: TYPES.find((one) => one === type) ?? "all" })}
      />
      <select
        value={filters.cat}
        aria-label={t.filterCategory}
        onChange={(e) => onChange({ cat: e.target.value })}
      >
        <option value="all">{t.allCategories}</option>
        {cats.map((cat) => (
          <option key={cat.id} value={cat.id}>
            {cat.label}
          </option>
        ))}
      </select>
      <input
        type="search"
        className="fin-buch-search"
        value={filters.q}
        aria-label={t.search}
        placeholder={t.searchHint}
        onChange={(e) => onChange({ q: e.target.value })}
      />
    </>
  );
}

/** Expected payments and hidden duplicates, which the sum of the list leaves out (ADR-0014). */
function NotListed({ stats, cats }: { stats: TransactionsStats; cats: Category[] }) {
  const t = useTexts(TEXTS);
  if (stats.expected.length === 0 && stats.deduplicatedCount === 0) return null;
  return (
    <div className="fin-buch-badges">
      {stats.expected.map((payment) => {
        const color = cats.find(({ id }) => id === payment.cat)?.color ?? "var(--muted)";
        return (
          <Badge key={payment.ruleId} title={t.expectedOn(fmtDate(payment.expectedDate))}>
            <span className="fin-inline">
              <span className="fin-dot" style={{ "--cat": color } as CSSProperties} />
              {t.expected(payment.label)} {fmtCents(payment.amountCents, true)}
            </span>
          </Badge>
        );
      })}
      {stats.deduplicatedCount > 0 && (
        <span className="fin-hint">{t.hidden(stats.deduplicatedCount)}</span>
      )}
    </div>
  );
}

interface MonthCardProps {
  stats: TransactionsStats;
  cats: Category[];
  deletion: DeleteBooking;
  onRecategorize: (row: TxRow) => void;
}

function MonthCard({ stats, cats, deletion, onRecategorize }: MonthCardProps) {
  const t = useTexts(TEXTS);
  const { short } = useMonthNames();
  const list = useRef<HTMLDivElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const focused = useFocusAfterDelete(deletion, { groups: stats.groups, list, heading });
  return (
    <Card>
      <h2 className="fin-buch-head" ref={heading} tabIndex={-1}>
        <span>
          {t.count(stats.totalCount)}
          {stats.month && ` · ${short(stats.month)}`}
        </span>
        <span className={`fin-num ${signClass(stats.totalSumCents)}`}>
          {fmtCents(stats.totalSumCents, true)}
        </span>
      </h2>
      <NotListed stats={stats} cats={cats} />
      <NeutralLine inCents={stats.neutralInCents} outCents={stats.neutralOutCents} />
      {stats.groups.length === 0 ? (
        <EmptyState>
          {t.empty} <a href={links.import}>{t.toImport}</a>
        </EmptyState>
      ) : (
        <div ref={list}>
          <BookingList
            groups={stats.groups}
            cats={cats}
            deletion={focused}
            markNeutral
            onRecategorize={onRecategorize}
          />
        </div>
      )}
    </Card>
  );
}

function useBookings(filters: Filters) {
  const api = useLedgerApi();
  const { filterMonth, setFilterMonth } = useMonthFilter();
  const all = { month: filterMonth, ...filters };
  const query = useQuery({
    queryKey: ledgerKeys.transactions(all),
    queryFn: () => api.stats.transactions(all),
    placeholderData: (last) => last,
  });
  return { query, setFilterMonth };
}

export function Haushaltsbuch() {
  const t = useTexts(TEXTS);
  const cats = useCats();
  const [filters, setFilters] = useState<Filters>({ type: "all", cat: "all", q: "" });
  const [recategorized, setRecategorized] = useState<TxRow | null>(null);
  const { query, setFilterMonth } = useBookings(filters);
  const opener = useRef<HTMLButtonElement>(null);
  const entry = useAddBooking(cats, opener);
  const deletion = useDeleteBooking();

  return (
    <div className="fin-page">
      <PageHead title={t.title} sub={t.sub} />
      <Alert messages={deletion.failures} />
      <CategoriesFailed />
      <div className="fin-toolbar fin-buch-toolbar">
        {query.data && (
          <MonthPicker
            months={query.data.months}
            value={query.data.month}
            onChange={setFilterMonth}
          />
        )}
        <FilterBar
          filters={filters}
          onChange={(patch) => setFilters((previous) => ({ ...previous, ...patch }))}
          cats={cats}
        />
        <button
          type="button"
          ref={opener}
          className="ui-btn ui-btn--primary"
          onClick={entry.toggle}
        >
          {t.addEntry}
        </button>
      </div>
      {entry.open && <BookingAddForm entry={entry} cats={cats} />}
      <Loaded query={query}>
        {(stats) => (
          <MonthCard
            stats={stats}
            cats={cats}
            deletion={deletion}
            onRecategorize={setRecategorized}
          />
        )}
      </Loaded>
      {recategorized && (
        <BookingCategoryDialog
          row={recategorized}
          cats={cats}
          onClose={() => setRecategorized(null)}
        />
      )}
    </div>
  );
}
