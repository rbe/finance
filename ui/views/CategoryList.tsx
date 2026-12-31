import { Card } from "@rbe/orgme-ui";
import { ArrowRight, ChevronDown, ChevronUp } from "lucide-react";
import { useState, type CSSProperties, type DragEvent } from "react";
import type { Category, DashboardStats } from "../../shared/kernel/types.ts";
import { ExpandableRow } from "../components/ExpandableRow.tsx";
import { useTexts } from "../language.ts";
import { DynIcon } from "../lib/icons.tsx";
import { links } from "../lib/links.ts";
import { TEXTS } from "./Einstellungen.texts.ts";
import { CategoryBudget } from "./CategoryBudget.tsx";
import { CategoryKeywords } from "./CategoryKeywords.tsx";
import {
  addKeyword,
  moveKeyword,
  moveRule,
  removeKeyword,
  type KeywordPlace,
} from "./CategoryRules.ts";
import type { CategoryWrites } from "./CategoryWrites.ts";

/** The keyword that the owner drags, and the list that it is over. */
function useKeywordDrag(writes: CategoryWrites) {
  const [dragged, setDragged] = useState<KeywordPlace | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const end = () => {
    setDragged(null);
    setOver(null);
  };
  const accepts = (catId: string) => dragged !== null && dragged.catId !== catId;

  return {
    end,
    start: (catId: string, index: number) => setDragged({ catId, index }),
    isOver: (catId: string) => over === catId && accepts(catId),
    target: (catId: string) => ({
      onDragOver: (event: DragEvent) => {
        if (!accepts(catId)) return;
        event.preventDefault();
        setOver(catId);
      },
      onDragLeave: () => setOver(null),
      onDrop: (event: DragEvent) => {
        event.preventDefault();
        const next = dragged && moveKeyword(writes.rules, dragged, catId);
        if (next) writes.saveRules(next);
        end();
      },
    }),
  };
}

type KeywordDragging = ReturnType<typeof useKeywordDrag>;

/** Offered only with the rules on screen: without them a press would replace them all. */
function Reorder({ cat, writes }: { cat: Category; writes: CategoryWrites }) {
  const t = useTexts(TEXTS);
  const index = writes.rules.findIndex((rule) => rule.cat === cat.id);
  const move = (to: number) => {
    const next = moveRule(writes.rules, index, to);
    if (next) writes.saveRules(next);
  };
  return (
    <span className="fin-settings-reorder">
      {writes.loaded && index >= 0 && (
        <>
          <button
            type="button"
            className="ui-btn ui-btn--ghost ui-btn--sm"
            aria-label={t.up(cat.label)}
            disabled={index === 0}
            onClick={() => move(index - 1)}
          >
            <ChevronUp size={14} aria-hidden="true" />
          </button>
          <button
            type="button"
            className="ui-btn ui-btn--ghost ui-btn--sm"
            aria-label={t.down(cat.label)}
            disabled={index === writes.rules.length - 1}
            onClick={() => move(index + 1)}
          >
            <ChevronDown size={14} aria-hidden="true" />
          </button>
        </>
      )}
    </span>
  );
}

interface RowKeywordsProps {
  cat: Category;
  writes: CategoryWrites;
  drag: KeywordDragging;
}

function RowKeywords({ cat, writes, drag }: RowKeywordsProps) {
  const t = useTexts(TEXTS);
  const rule = writes.rules.find((r) => r.cat === cat.id);
  if (!rule) return <p className="fin-hint">{t.noKeywordRules}</p>;
  return (
    <div className={drag.isOver(cat.id) ? "fin-settings-drop" : undefined} {...drag.target(cat.id)}>
      <CategoryKeywords
        name={cat.label}
        keywords={rule.kw}
        drag={{ start: (index) => drag.start(cat.id, index), end: drag.end }}
        onAdd={(keyword) => writes.saveRules(addKeyword(writes.rules, cat.id, keyword))}
        onRemove={(index) => writes.saveRules(removeKeyword(writes.rules, cat.id, index))}
      />
    </div>
  );
}

interface CategoryRowProps extends RowKeywordsProps {
  status: DashboardStats["budgetStatus"][number] | undefined;
  expanded: boolean;
  onToggle: () => void;
  onEdit: () => void;
  focused: boolean;
}

function CategoryRow(props: CategoryRowProps) {
  const { cat, writes, drag, status, expanded, onToggle, onEdit, focused } = props;
  const t = useTexts(TEXTS);
  const count = writes.rules.find((rule) => rule.cat === cat.id)?.kw.length ?? 0;
  return (
    <ExpandableRow
      expanded={expanded}
      onToggle={onToggle}
      label={t.keywordsOf(cat.label, count)}
      lead={
        <>
          <Reorder cat={cat} writes={writes} />
          <button
            type="button"
            className="fin-settings-edit"
            aria-label={t.edit(cat.label)}
            autoFocus={focused}
            onClick={onEdit}
          >
            <span
              className="fin-cat fin-settings-icon"
              style={{ "--cat": cat.color } as CSSProperties}
              aria-hidden="true"
            >
              <DynIcon name={cat.icon} size={16} />
            </span>
            <span className="fin-settings-name">{cat.label}</span>
          </button>
        </>
      }
      actions={
        <>
          <CategoryBudget
            cat={cat}
            status={status}
            onSave={(budgetCents) => writes.updateCategory({ ...cat, budgetCents })}
          />
          <a
            className="ui-btn ui-btn--ghost ui-btn--sm"
            href={links.category(cat.id)}
            aria-label={t.show(cat.label)}
          >
            <ArrowRight size={14} aria-hidden="true" />
          </a>
        </>
      }
      detail={<RowKeywords cat={cat} writes={writes} drag={drag} />}
    >
      <span className="fin-hint">{t.keywordCount(count)}</span>
    </ExpandableRow>
  );
}

interface CategoryListProps {
  cats: Category[];
  writes: CategoryWrites;
  budgets: DashboardStats["budgetStatus"];
  expanded: ReadonlySet<string>;
  onToggle: (catId: string) => void;
  onEdit: (cat: Category) => void;
  /** The category whose edit button takes the focus when the list comes back. */
  focusOn: string | null;
}

export function CategoryList({
  cats,
  writes,
  budgets,
  expanded,
  onToggle,
  onEdit,
  focusOn,
}: CategoryListProps) {
  const drag = useKeywordDrag(writes);
  return (
    <Card className="fin-settings-list">
      <ul className="fin-rows">
        {cats.map((cat) => (
          <CategoryRow
            key={cat.id}
            cat={cat}
            writes={writes}
            drag={drag}
            status={budgets.find(({ catId }) => catId === cat.id)}
            expanded={expanded.has(cat.id)}
            onToggle={() => onToggle(cat.id)}
            onEdit={() => onEdit(cat)}
            focused={focusOn === cat.id}
          />
        ))}
      </ul>
    </Card>
  );
}
