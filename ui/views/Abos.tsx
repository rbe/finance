import { Card, EmptyState, KPI, KPIRow, PageHead } from "@rbe/orgme-ui";
import { useQuery } from "@tanstack/react-query";
import { Lightbulb } from "lucide-react";
import { useId, useState } from "react";
import { fmtCents } from "../../shared/kernel/format.ts";
import type { RecurringItem, RecurringRule, RecurringStats } from "../../shared/kernel/types.ts";
import { Alert } from "../components/Alert.tsx";
import { CategoriesFailed } from "../components/CategoriesFailed.tsx";
import { Loaded } from "../components/Loaded.tsx";
import { useTexts } from "../language.ts";
import { useProblem } from "../lib/http.ts";
import { ledgerKeys, useLedgerApi } from "../lib/ledgerApi.ts";
import { useCats } from "../lib/ledgerQueries.ts";
import { links, openPage } from "../lib/links.ts";
import { useMonthFilter } from "../lib/monthFilter.ts";
import type { AboHandlers } from "./AboActions.tsx";
import { useFocusAfterIgnore } from "./AboIgnoreFocus.ts";
import { AboDialogs, type OpenAboDialog } from "./AboDialogs.tsx";
import { AboList, type AboListContext } from "./AboList.tsx";
import { TEXTS } from "./Abos.texts.ts";
import { useAboWrites, type AboWrites } from "./AboWrites.ts";
import "./abos.css";

function Totals({ stats }: { stats: RecurringStats }) {
  const t = useTexts(TEXTS);
  return (
    <Card>
      <KPIRow>
        <KPI label={t.detected} value={stats.items.length} />
        <KPI label={t.costMonth} value={fmtCents(Math.abs(stats.totalMonthlyCents))} />
        <KPI label={t.costYear} value={fmtCents(Math.abs(stats.totalYearlyCents))} />
      </KPIRow>
    </Card>
  );
}

function NothingFound({ searching }: { searching: boolean }) {
  const t = useTexts(TEXTS);
  return (
    <EmptyState>
      {t.none} {searching ? t.noneSearch : t.noneHint}{" "}
      {!searching && <a href={links.import}>{t.toImport}</a>}
    </EmptyState>
  );
}

function SavingsHint({ stats }: { stats: RecurringStats }) {
  const t = useTexts(TEXTS);
  if (stats.items.length === 0) return null;
  const yearly = fmtCents(Math.abs(stats.totalYearlyCents));
  return (
    <Card title={t.savings}>
      <p className="fin-inline">
        <Lightbulb size={16} aria-hidden="true" />
        {t.savingsText(stats.items.length, yearly)}
      </p>
    </Card>
  );
}

interface ListsProps {
  stats: RecurringStats;
  context: AboListContext;
  searching: boolean;
}

/** Costs, then unconfirmed costs, then income. Income never counts as a cost. */
function Lists({ stats, context, searching }: ListsProps) {
  const t = useTexts(TEXTS);
  return (
    <>
      <AboList
        name="items"
        title={t.recurring}
        items={stats.items}
        context={context}
        empty={<NothingFound searching={searching} />}
      />
      {stats.unconfirmed.length > 0 && (
        <AboList
          name="unconfirmed"
          title={t.unconfirmed(stats.unconfirmed.length)}
          hint={t.unconfirmedHint}
          items={stats.unconfirmed}
          context={context}
          className="fin-abo-unconfirmed"
        />
      )}
      {stats.income.length > 0 && (
        <AboList
          name="income"
          title={t.income}
          hint={t.incomeHint}
          direction="income"
          items={stats.income}
          context={context}
        />
      )}
    </>
  );
}

function useExpanded() {
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(new Set());
  function toggle(key: string) {
    setExpanded((before) => {
      const next = new Set(before);
      if (!next.delete(key)) next.add(key);
      return next;
    });
  }
  return { expanded, toggle };
}

interface HandlerInput {
  rules: RecurringRule[];
  writes: AboWrites;
  open: (dialog: OpenAboDialog) => void;
  beforeIgnore: (item: RecurringItem) => void;
}

function useAboHandlers({ rules, writes, open, beforeIgnore }: HandlerInput): AboHandlers {
  const { setFilterMonth } = useMonthFilter();
  return {
    ignore: (item) => {
      beforeIgnore(item);
      writes.ignore.mutate(item.key);
    },
    categorize: (item) => open({ kind: "category", item }),
    remind: (item) => open({ kind: "reminder", item }),
    clearReminder: (item) => writes.reminder.mutate({ key: item.key, date: null }),
    showInBook: (item) => {
      const month = item.transactions[0]?.date.slice(0, 7);
      if (month) setFilterMonth(month);
      openPage(links.bookings);
    },
    editRule: (item, direction) => {
      const rule = rules.find((r) => r.match.descKey === item.key && r.direction === direction);
      if (rule) open({ kind: "rule", rule });
      else writes.createRule.mutate({ key: item.key, direction });
    },
  };
}

interface ContentProps {
  stats: RecurringStats;
  rules: RecurringRule[];
  searching: boolean;
}

function Content({ stats, rules, searching }: ContentProps) {
  const t = useTexts(TEXTS);
  const problem = useProblem();
  const cats = useCats();
  const { expanded, toggle } = useExpanded();
  const [dialog, setDialog] = useState<OpenAboDialog | null>(null);
  const writes = useAboWrites({
    onSaved: () => setDialog(null),
    onRuleCreated: (rule) => setDialog({ kind: "rule", rule }),
  });
  const { root, remember } = useFocusAfterIgnore(stats);
  const on = useAboHandlers({ rules, writes, open: setDialog, beforeIgnore: remember });
  const { failure } = writes;
  const failures = failure ? [`${t.failed[failure.action]}: ${problem(failure.error)}`] : [];
  return (
    <div ref={root} className="fin-stack">
      {!dialog && <Alert messages={failures} />}
      <Totals stats={stats} />
      <Lists
        stats={stats}
        context={{ cats, rules, expanded, onToggle: toggle, on }}
        searching={searching}
      />
      <SavingsHint stats={stats} />
      {dialog && (
        <AboDialogs
          dialog={dialog}
          cats={cats}
          writes={writes}
          failures={failures}
          onClose={() => setDialog(null)}
        />
      )}
    </div>
  );
}

export function Abos() {
  const t = useTexts(TEXTS);
  const api = useLedgerApi();
  const searchId = useId();
  const [search, setSearch] = useState("");
  const stats = useQuery({
    queryKey: ledgerKeys.recurring(search),
    queryFn: () => api.stats.recurring(search),
    placeholderData: (last) => last,
  });
  // Without the rules, "define" would store a second rule for the same series.
  const rules = useQuery({ queryKey: ledgerKeys.recurringRules(), queryFn: api.recurring.rules });
  return (
    <div className="fin-page">
      <PageHead title={t.title} sub={t.sub} />
      <CategoriesFailed />
      <div className="fin-field">
        <label htmlFor={searchId}>{t.search}</label>
        <input
          id={searchId}
          type="search"
          value={search}
          placeholder={t.searchExample}
          onChange={(e) => setSearch(e.target.value)}
        />
      </div>
      <Loaded query={rules}>
        {(storedRules) => (
          <Loaded query={stats}>
            {(found) => (
              <Content stats={found} rules={storedRules} searching={search.trim() !== ""} />
            )}
          </Loaded>
        )}
      </Loaded>
    </div>
  );
}
