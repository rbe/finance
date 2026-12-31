import { Btn, EmptyState, PageHead } from "@rbe/orgme-ui";
import { useQuery } from "@tanstack/react-query";
import { RefreshCw } from "lucide-react";
import { useState } from "react";
import { fmtCents } from "../../shared/kernel/format.ts";
import type { Category } from "../../shared/kernel/types.ts";
import { Alert } from "../components/Alert.tsx";
import { Loaded } from "../components/Loaded.tsx";
import { useTexts } from "../language.ts";
import { COLORS } from "../lib/categories.ts";
import { useProblem } from "../lib/http.ts";
import { ledgerKeys, useLedgerApi } from "../lib/ledgerApi.ts";
import { useCatsQuery } from "../lib/ledgerQueries.ts";
import { TEXTS } from "./Einstellungen.texts.ts";
import { CategoryForm } from "./CategoryForm.tsx";
import { CategoryList } from "./CategoryList.tsx";
import { useCategoryWrites, type CategoryWrites } from "./CategoryWrites.ts";
import "./settings.css";

/** The openers of the editor besides the categories, which go by their id. */
const ADD_BUTTON = "add-button";
const HEADING = "heading";

const takeFocus = (element: HTMLElement | null) => element?.focus();

/** The category in the editor. */
interface Editing {
  category: Category;
  isNew: boolean;
}

function newCategory(): Category {
  return {
    id: `cat_${Date.now()}`,
    label: "",
    icon: "Package",
    budgetCents: 0,
    color: COLORS[0],
  };
}

/** The failures of the writes, and the locked rules with a way to load them again. */
function Failures({ writes }: { writes: CategoryWrites }) {
  const t = useTexts(TEXTS);
  const problem = useProblem();
  const texts = { save: t.saveFailed, delete: t.deleteFailed, backfill: t.backfillFailed };
  const failure = writes.failure;
  const messages = [
    ...(writes.rulesFailed ? [t.rulesUnavailable] : []),
    ...(!failure
      ? []
      : failure.kind === "rulesUnavailable"
        ? [t.rulesUnavailable]
        : [texts[failure.kind](problem(failure.error))]),
  ];
  return (
    <>
      <Alert messages={[...new Set(messages)]} />
      {writes.rulesFailed && (
        <Btn variant="secondary" size="sm" onClick={writes.reloadRules}>
          {t.reloadRules}
        </Btn>
      )}
    </>
  );
}

function RecategorizeLine({ state }: { state: CategoryWrites["recategorize"]["state"] }) {
  const t = useTexts(TEXTS);
  const problem = useProblem();
  if (state === null) return null;
  if (state.step === "failed") {
    return <Alert messages={[t.recategorizeFailed(problem(state.error))]} />;
  }
  return (
    <p className="fin-hint" role="status">
      {state.step === "running"
        ? t.recategorizing
        : t.recategorized(state.updated, state.months, state.kept)}
    </p>
  );
}

/** The newest month with the budgets against the spending, both from the server. */
function useBudgets() {
  const api = useLedgerApi();
  return useQuery({
    queryKey: ledgerKeys.dashboard(null),
    queryFn: () => api.stats.dashboard(null),
  });
}

interface OverviewProps {
  /** Takes the focus when the overview comes back from the editor. */
  focusOn: string | null;
  cats: Category[];
  writes: CategoryWrites;
  expanded: ReadonlySet<string>;
  onToggle: (catId: string) => void;
  onEdit: (editing: Editing) => void;
}

function Overview(props: OverviewProps) {
  const { focusOn, cats, writes, expanded, onToggle, onEdit } = props;
  const t = useTexts(TEXTS);
  const budgets = useBudgets();
  return (
    <>
      <PageHead
        title={
          <span tabIndex={-1} ref={focusOn === HEADING ? takeFocus : undefined}>
            {t.title}
          </span>
        }
        sub={t.sub}
      >
        <div className="fin-toolbar">
          <Btn variant="secondary" onClick={writes.recategorize.start}>
            <RefreshCw size={14} aria-hidden="true" /> {t.recategorize}
          </Btn>
          <button
            type="button"
            className="ui-btn ui-btn--primary"
            autoFocus={focusOn === ADD_BUTTON}
            onClick={() => onEdit({ category: newCategory(), isNew: true })}
          >
            {t.add}
          </button>
        </div>
      </PageHead>
      <Failures writes={writes} />
      <RecategorizeLine state={writes.recategorize.state} />
      {cats.length === 0 ? (
        <EmptyState>{t.empty}</EmptyState>
      ) : (
        <CategoryList
          cats={cats}
          writes={writes}
          budgets={budgets.data?.budgetStatus ?? []}
          expanded={expanded}
          onToggle={onToggle}
          focusOn={focusOn}
          onEdit={(category) => onEdit({ category, isNew: false })}
        />
      )}
      <Loaded query={budgets}>
        {({ totalBudgetCents }) => (
          <p className="ui-note">
            {t.total}:{" "}
            <strong>
              {fmtCents(totalBudgetCents)}
              {t.perMonth}
            </strong>
            {" · "}
            {t.configured(cats.length)}
          </p>
        )}
      </Loaded>
    </>
  );
}

function Categories({ cats }: { cats: Category[] }) {
  const writes = useCategoryWrites(cats);
  const [editing, setEditing] = useState<Editing | null>(null);
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(new Set());
  const [focusOn, setFocusOn] = useState<string | null>(null);

  function close(opener: string) {
    setFocusOn(opener);
    setEditing(null);
  }

  function toggle(catId: string) {
    setExpanded((before) => {
      const next = new Set(before);
      if (!next.delete(catId)) next.add(catId);
      return next;
    });
  }

  if (editing) {
    return (
      <>
        <Failures writes={writes} />
        <RecategorizeLine state={writes.recategorize.state} />
        <CategoryForm
          key={editing.category.id}
          initial={editing.category}
          isNew={editing.isNew}
          writes={writes}
          onClose={() => close(editing.isNew ? ADD_BUTTON : editing.category.id)}
          onDeleted={() => {
            const next = cats[cats.findIndex(({ id }) => id === editing.category.id) + 1];
            close(next?.id ?? HEADING);
          }}
        />
      </>
    );
  }
  return (
    <Overview
      focusOn={focusOn}
      cats={cats}
      writes={writes}
      expanded={expanded}
      onToggle={toggle}
      onEdit={setEditing}
    />
  );
}

/** The categories with their budgets and keyword rules. No write before the list is loaded. */
export function Einstellungen() {
  const t = useTexts(TEXTS);
  const query = useCatsQuery();
  return (
    <div className="fin-page">
      {query.data === undefined && <PageHead title={t.title} sub={t.sub} />}
      <Loaded query={query}>{(cats) => <Categories cats={cats} />}</Loaded>
    </div>
  );
}
