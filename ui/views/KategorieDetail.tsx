import { Card, EmptyState, KPI, KPIRow, PageHead } from "@rbe/orgme-ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft } from "lucide-react";
import { useRef } from "react";
import { fmtCents } from "../../shared/kernel/format.ts";
import type { Category, KategorieStats } from "../../shared/kernel/types.ts";
import { FALLBACK_CAT_ID } from "../../shared/ledger/categorize.ts";
import { Alert } from "../components/Alert.tsx";
import { CategoryIcon } from "../components/CategoryIcon.tsx";
import { Loaded } from "../components/Loaded.tsx";
import { MonthPicker } from "../components/MonthPicker.tsx";
import { useTexts } from "../language.ts";
import { useProblem } from "../lib/http.ts";
import { invalidateLedgerData, ledgerKeys, useLedgerApi } from "../lib/ledgerApi.ts";
import { useCatsQuery, useSaveCats } from "../lib/ledgerQueries.ts";
import { links, openPage, useAddressParameter } from "../lib/links.ts";
import { useMonthFilter } from "../lib/monthFilter.ts";
import { useMonthNames } from "../lib/monthNames.ts";
import { DeleteButton, useArmed, useDeleteBooking, useFocusAfterDelete } from "./BookingDelete.tsx";
import { BookingList, signClass } from "./BookingList.tsx";
import { TEXTS } from "./KategorieDetail.texts.ts";
import "./bookings.css";

/** Deletes a category and its keyword rules, then opens the settings. */
function useDeleteCategory(cats: Category[]) {
  const t = useTexts(TEXTS);
  const problem = useProblem();
  const api = useLedgerApi();
  const queryClient = useQueryClient();
  const saveCats = useSaveCats();
  const mutation = useMutation({
    meta: { errorHandledLocally: true },
    mutationFn: async (id: string) => {
      await saveCats.mutateAsync(cats.filter((cat) => cat.id !== id));
      const rules = await api.catRules.get();
      const remaining = rules.filter((rule) => rule.cat !== id);
      if (remaining.length !== rules.length) await api.catRules.set(remaining);
    },
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ledgerKeys.catRules() }),
        invalidateLedgerData(queryClient),
      ]);
      openPage(links.settings);
    },
  });
  return {
    remove: mutation.mutate,
    pending: mutation.isPending,
    failures: mutation.error ? [`${t.deleteFailed}: ${problem(mutation.error)}`] : [],
  };
}

type CategoryDeletion = ReturnType<typeof useDeleteCategory>;

/** "Sonstiges" takes every booking without a category, so it has no delete button. */
function CategoryDelete({ cat, deletion }: { cat: Category; deletion: CategoryDeletion }) {
  const [armed, setArmed] = useArmed();
  if (cat.id === FALLBACK_CAT_ID) return null;
  const click = () => {
    if (armed !== cat.id) return setArmed(cat.id);
    setArmed(null);
    deletion.remove(cat.id);
  };
  return (
    <DeleteButton
      name={cat.label}
      armed={armed === cat.id}
      disabled={deletion.pending}
      onClick={click}
    />
  );
}

function Figure({ cents }: { cents: number }) {
  return <strong className={signClass(cents)}>{fmtCents(cents, true)}</strong>;
}

function Figures({ stats }: { stats: KategorieStats }) {
  const t = useTexts(TEXTS);
  const { short } = useMonthNames();
  return (
    <Card>
      <KPIRow>
        <KPI
          label={t.month(short(stats.month), stats.totalCount)}
          value={<Figure cents={stats.totalAmountCents} />}
        />
        <KPI
          label={t.allTime(stats.allTimeCount, stats.monthsWithTx)}
          value={<Figure cents={stats.allTimeAmountCents} />}
        />
        <KPI label={t.average} value={<Figure cents={stats.avgPerMonthCents} />} />
      </KPIRow>
    </Card>
  );
}

function Bookings({ stats, cats }: { stats: KategorieStats; cats: Category[] }) {
  const t = useTexts(TEXTS);
  const { short } = useMonthNames();
  const list = useRef<HTMLDivElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const deletion = useFocusAfterDelete(useDeleteBooking(), {
    groups: stats.groups,
    list,
    heading,
  });
  return (
    <Card>
      <Alert messages={deletion.failures} />
      <h2 className="fin-buch-head" ref={heading} tabIndex={-1}>
        <span>
          {t.count(stats.totalCount)}
          {stats.month && ` · ${short(stats.month)}`}
        </span>
        <span className={`fin-num ${signClass(stats.totalAmountCents)}`}>
          {fmtCents(stats.totalAmountCents, true)}
        </span>
      </h2>
      {stats.groups.length === 0 ? (
        <EmptyState>
          {t.empty} <a href={links.bookings}>{t.toBookings}</a>
        </EmptyState>
      ) : (
        <div ref={list}>
          <BookingList groups={stats.groups} cats={cats} deletion={deletion} />
        </div>
      )}
    </Card>
  );
}

function CategoryBookings({ cat, cats }: { cat: Category; cats: Category[] }) {
  const api = useLedgerApi();
  const { filterMonth, setFilterMonth } = useMonthFilter();
  const query = useQuery({
    queryKey: ledgerKeys.kategorie(cat.id, filterMonth),
    queryFn: () => api.stats.kategorie(cat.id, filterMonth),
    placeholderData: (last) => last,
  });
  return (
    <Loaded query={query}>
      {(stats) => (
        <>
          <MonthPicker months={stats.months} value={stats.month} onChange={setFilterMonth} />
          <Figures stats={stats} />
          <Bookings stats={stats} cats={cats} />
        </>
      )}
    </Loaded>
  );
}

function NoCategory({ reason }: { reason: string }) {
  const t = useTexts(TEXTS);
  return (
    <>
      <PageHead title={t.title} />
      <EmptyState>
        {reason} <a href={links.settings}>{t.toSettings}</a>
      </EmptyState>
    </>
  );
}

interface CategoryPageProps {
  cat: Category;
  cats: Category[];
  deletion: CategoryDeletion;
}

function CategoryPage({ cat, cats, deletion }: CategoryPageProps) {
  const t = useTexts(TEXTS);
  return (
    <>
      <PageHead
        title={
          <span className="fin-inline">
            <CategoryIcon cat={cat.id} cats={cats} size={36} />
            {cat.label}
          </span>
        }
        sub={t.sub}
      />
      <div className="fin-toolbar">
        <a className="ui-btn ui-btn--secondary" href={links.settings} aria-label={t.back}>
          <ArrowLeft size={16} aria-hidden="true" />
        </a>
        <CategoryDelete cat={cat} deletion={deletion} />
      </div>
      <CategoryBookings key={cat.id} cat={cat} cats={cats} />
    </>
  );
}

/** The page of the category that the address names: `kat?id=<id>`. */
export function KategorieDetail() {
  const t = useTexts(TEXTS);
  const [id] = useAddressParameter("id");
  const catsQuery = useCatsQuery();
  // Above the page of the category: the deleted category leaves the list at once.
  const deletion = useDeleteCategory(catsQuery.data ?? []);

  return (
    <div className="fin-page">
      <Alert messages={deletion.failures} />
      {!id ? (
        <NoCategory reason={t.none} />
      ) : (
        <Loaded query={catsQuery}>
          {(cats) => {
            const cat = cats.find((one) => one.id === id);
            return cat ? (
              <CategoryPage cat={cat} cats={cats} deletion={deletion} />
            ) : (
              <NoCategory reason={t.notFound} />
            );
          }}
        </Loaded>
      )}
    </div>
  );
}
