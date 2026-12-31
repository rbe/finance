import { Card, EmptyState, KPI, KPIRow, PageHead } from "@rbe/orgme-ui";
import { useQuery } from "@tanstack/react-query";
import type { CSSProperties } from "react";
import {
  Area,
  AreaChart,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { fmtCents } from "../../shared/kernel/format.ts";
import type { Category, DashboardStats } from "../../shared/kernel/types.ts";
import { ChartTip } from "../components/ChartTip.tsx";
import { CategoriesFailed } from "../components/CategoriesFailed.tsx";
import { Loaded } from "../components/Loaded.tsx";
import { MonthPicker } from "../components/MonthPicker.tsx";
import { NeutralLine } from "../components/NeutralLine.tsx";
import { useTexts } from "../language.ts";
import { AXIS, inThousands } from "../lib/chart.ts";
import { DynIcon } from "../lib/icons.tsx";
import { ledgerKeys, useLedgerApi } from "../lib/ledgerApi.ts";
import { useCats } from "../lib/ledgerQueries.ts";
import { useMonthFilter } from "../lib/monthFilter.ts";
import { useMonthNames } from "../lib/monthNames.ts";
import { links } from "../lib/links.ts";
import { TEXTS } from "./Dashboard.texts.ts";

/** Expected payments and hidden duplicates. The totals below count neither (ADR-0014). */
function NotCounted({ stats }: { stats: DashboardStats }) {
  const t = useTexts(TEXTS);
  const expected = [stats.expectedIncomeCents, stats.expectedExpenseCents].filter((c) => c !== 0);
  return (
    <>
      {stats.expected.length > 0 && (
        <p className="fin-hint">
          {t.expected}: {expected.map((cents) => fmtCents(cents, true)).join(" · ")}
        </p>
      )}
      {stats.deduplicatedCount > 0 && (
        <p className="fin-hint">{t.hidden(stats.deduplicatedCount)}</p>
      )}
      <NeutralLine inCents={stats.neutralInCents} outCents={stats.neutralOutCents} />
    </>
  );
}

function Totals({ stats }: { stats: DashboardStats }) {
  const t = useTexts(TEXTS);
  return (
    <Card>
      <KPIRow>
        <KPI label={t.income} value={fmtCents(stats.incomeCents)} />
        <KPI label={t.expenses} value={fmtCents(Math.abs(stats.expenseCents))} />
        <KPI label={t.balance} value={fmtCents(stats.balanceCents)} />
        <KPI label={t.saveRate} value={`${stats.saveRate.toFixed(1).replace(".", ",")} %`} />
      </KPIRow>
    </Card>
  );
}

function TrendCard({ trend }: Pick<DashboardStats, "trend">) {
  const t = useTexts(TEXTS);
  const { short } = useMonthNames();
  const points = trend.map((point) => ({ ...point, name: short(point.month) }));
  return (
    <Card title={t.trend}>
      <div role="img" aria-label={t.trendChart}>
        <ResponsiveContainer width="100%" height={200}>
          <AreaChart data={points}>
            <XAxis dataKey="name" {...AXIS} />
            <YAxis {...AXIS} tickFormatter={inThousands} />
            <Tooltip content={<ChartTip />} />
            <Area
              isAnimationActive={false}
              dataKey="incomeCents"
              name={t.income}
              stroke="var(--ok)"
              fill="var(--ok-soft)"
              fillOpacity={0.6}
              strokeWidth={2}
            />
            <Area
              isAnimationActive={false}
              dataKey="expenseCents"
              name={t.expenses}
              stroke="var(--bad)"
              fill="var(--bad-soft)"
              fillOpacity={0.6}
              strokeWidth={2}
              strokeDasharray="5 3"
            />
          </AreaChart>
        </ResponsiveContainer>
      </div>
      <p className="fin-legend">
        <span className="fin-legend-line" style={{ color: "var(--ok)" }} /> {t.income}
        <span
          className="fin-legend-line fin-legend-line--dashed"
          style={{ color: "var(--bad)" }}
        />{" "}
        {t.expenses}
      </p>
    </Card>
  );
}

type Spending = Category & { spentCents: number };

function spendingOf(stats: DashboardStats, cats: Category[]): Spending[] {
  return stats.byCat.flatMap(({ catId, spentCents }) => {
    const cat = cats.find(({ id }) => id === catId);
    return cat ? [{ ...cat, spentCents }] : [];
  });
}

function CategoriesCard({ stats, cats }: { stats: DashboardStats; cats: Category[] }) {
  const t = useTexts(TEXTS);
  const spending = spendingOf(stats, cats);
  return (
    <Card title={t.categories}>
      {spending.length === 0 ? (
        <EmptyState>{t.noExpenses}</EmptyState>
      ) : (
        <>
          <div role="img" aria-label={t.categoriesChart}>
            <ResponsiveContainer width="100%" height={120}>
              <PieChart>
                <Pie
                  isAnimationActive={false}
                  data={spending}
                  dataKey="spentCents"
                  nameKey="label"
                  outerRadius={54}
                  innerRadius={30}
                  paddingAngle={2}
                >
                  {spending.map((cat) => (
                    <Cell key={cat.id} fill={cat.color} />
                  ))}
                </Pie>
                <Tooltip content={<ChartTip />} />
              </PieChart>
            </ResponsiveContainer>
          </div>
          <ul className="fin-list">
            {spending.map((cat) => (
              <li key={cat.id} className="fin-pair">
                <span className="fin-inline">
                  <span className="fin-dot" style={{ "--cat": cat.color } as CSSProperties} />
                  {cat.label}
                </span>
                <span className="fin-num">{fmtCents(cat.spentCents)}</span>
              </li>
            ))}
          </ul>
        </>
      )}
    </Card>
  );
}

function BudgetCard({ stats, cats }: { stats: DashboardStats; cats: Category[] }) {
  const t = useTexts(TEXTS);
  const budgets = stats.budgetStatus.filter(({ budgetCents }) => budgetCents > 0);
  return (
    <Card title={t.budget}>
      {budgets.length === 0 && <EmptyState>{t.noBudget}</EmptyState>}
      <ul className="fin-list fin-list--grid">
        {budgets.map(({ catId, spentCents, budgetCents, pct, over }) => {
          const cat = cats.find(({ id }) => id === catId);
          if (!cat) return null;
          return (
            <li key={catId}>
              <div className="fin-pair">
                <span className="fin-inline">
                  <DynIcon name={cat.icon} size={14} />
                  {cat.label}
                </span>
                <span className="fin-num">
                  {fmtCents(spentCents)} / {fmtCents(budgetCents)}
                </span>
              </div>
              <div className="fin-track" aria-hidden="true">
                <div
                  className={over ? "fin-track-fill fin-track-fill--over" : "fin-track-fill"}
                  style={{ width: `${pct}%` }}
                />
              </div>
              <div className={over ? "fin-hint fin-bad" : "fin-hint"}>
                {pct.toFixed(0)} %{over && `, ${t.over}`}
              </div>
            </li>
          );
        })}
      </ul>
    </Card>
  );
}

export function Dashboard() {
  const t = useTexts(TEXTS);
  const api = useLedgerApi();
  const cats = useCats();
  const { filterMonth, setFilterMonth } = useMonthFilter();
  const query = useQuery({
    queryKey: ledgerKeys.dashboard(filterMonth),
    queryFn: () => api.stats.dashboard(filterMonth),
    placeholderData: (last) => last,
  });

  return (
    <div className="fin-page">
      <PageHead title={t.title} sub={t.sub} />
      <CategoriesFailed />
      <Loaded query={query}>
        {(stats) =>
          stats.months.length === 0 ? (
            <EmptyState>
              {t.empty} <a href={links.import}>{t.toImport}</a>
            </EmptyState>
          ) : (
            <>
              <MonthPicker
                months={stats.months}
                value={filterMonth ?? stats.months[0]}
                onChange={setFilterMonth}
              />
              <NotCounted stats={stats} />
              <Totals stats={stats} />
              <div className="fin-columns">
                <TrendCard trend={stats.trend} />
                <CategoriesCard stats={stats} cats={cats} />
              </div>
              <BudgetCard stats={stats} cats={cats} />
            </>
          )
        }
      </Loaded>
    </div>
  );
}
