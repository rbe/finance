import { Card, EmptyState } from "@rbe/orgme-ui";
import type { CSSProperties } from "react";
import { fmtCents } from "../../shared/kernel/format.ts";
import type { Category, JahresansichtStats } from "../../shared/kernel/types.ts";
import { CategoryIcon } from "../components/CategoryIcon.tsx";
import { useTexts } from "../language.ts";
import { useCats } from "../lib/ledgerQueries.ts";
import { TEXTS } from "./Jahresansicht.texts.ts";

type CategoryYear = JahresansichtStats["catYear"][number];

function CategoryRow({ year, category }: { year: CategoryYear; category: Category }) {
  const t = useTexts(TEXTS);
  const tone = year.over ? "fin-bad" : "fin-ok";
  return (
    <li className="fin-jahr-category">
      <CategoryIcon cat={category.id} cats={[category]} size={28} />
      <div className="fin-jahr-category-text">
        <div className="fin-pair">
          <span>{category.label}</span>
          <span className={`fin-num ${tone}`}>{fmtCents(year.spentCents)}</span>
        </div>
        <div className="fin-track" aria-hidden="true">
          <div
            className="fin-jahr-fill"
            style={{ width: `${year.pct}%`, "--cat": category.color } as CSSProperties}
          />
        </div>
        <span className={`fin-hint ${tone}`}>
          {year.pct.toFixed(0)} %{year.over && `, ${t.over}`}
        </span>
      </div>
    </li>
  );
}

export function JahresansichtCategories({ catYear }: Pick<JahresansichtStats, "catYear">) {
  const t = useTexts(TEXTS);
  const cats = useCats();
  // A copy: the list belongs to the cache of the query.
  const largestFirst = [...catYear].sort((a, b) => b.spentCents - a.spentCents);
  return (
    <Card title={t.categories}>
      {largestFirst.length === 0 && <EmptyState>{t.noExpenses}</EmptyState>}
      <ul className="fin-list">
        {largestFirst.map((year) => {
          const category = cats.find(({ id }) => id === year.catId);
          return category ? <CategoryRow key={year.catId} year={year} category={category} /> : null;
        })}
      </ul>
    </Card>
  );
}
