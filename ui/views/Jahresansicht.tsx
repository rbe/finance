import { ChipGroup, PageHead } from "@rbe/orgme-ui";
import { useQuery } from "@tanstack/react-query";
import { CategoriesFailed } from "../components/CategoriesFailed.tsx";
import { Loaded } from "../components/Loaded.tsx";
import { useTexts } from "../language.ts";
import { ledgerKeys, useLedgerApi } from "../lib/ledgerApi.ts";
import { useAddressParameter } from "../lib/links.ts";
import { JahresansichtCategories } from "./JahresansichtCategories.tsx";
import { JahresansichtChart } from "./JahresansichtChart.tsx";
import { JahresansichtMonths } from "./JahresansichtMonths.tsx";
import { TEXTS } from "./Jahresansicht.texts.ts";
import "./jahr.css";

/** The year of the address (`jahr?year=2026`), so that a reload keeps it. */
function useYear(): [number, (year: string) => void] {
  const [parameter, setParameter] = useAddressParameter("year");
  return [Number(parameter) || new Date().getFullYear(), setParameter];
}

export function Jahresansicht() {
  const t = useTexts(TEXTS);
  const api = useLedgerApi();
  const [year, setYear] = useYear();
  const query = useQuery({
    queryKey: ledgerKeys.jahresansicht(year),
    queryFn: () => api.stats.jahresansicht(year),
    placeholderData: (last) => last,
  });

  return (
    <div className="fin-page">
      <PageHead title={t.title} sub={t.sub} />
      <CategoriesFailed />
      <Loaded query={query}>
        {(stats) => (
          <div className="fin-stack">
            {stats.years.length > 0 && (
              <ChipGroup
                label={t.year}
                options={stats.years.map((y) => ({ value: String(y), label: String(y) }))}
                // The server answers with another year when it has none for the address.
                value={String(query.isPlaceholderData ? year : stats.year)}
                onChange={setYear}
              />
            )}
            <JahresansichtChart monthly={stats.monthly} />
            <JahresansichtMonths year={stats.year} rows={stats.monthlyNonEmpty} />
            <JahresansichtCategories catYear={stats.catYear} />
          </div>
        )}
      </Loaded>
    </div>
  );
}
