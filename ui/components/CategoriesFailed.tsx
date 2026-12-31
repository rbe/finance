import { ErrorState } from "@rbe/orgme-ui";
import { useTexts, type Language } from "../language.ts";
import { useProblem } from "../lib/http.ts";
import { useCatsQuery } from "../lib/ledgerQueries.ts";

const de = { failed: "Kategorien nicht geladen", again: "Kategorien erneut laden" };
const TEXTS: Record<Language, typeof de> = {
  de,
  en: { failed: "Categories not loaded", again: "Load categories again" },
};

/** Without this, a page that shows categories shows none and gives no reason. */
export function CategoriesFailed() {
  const t = useTexts(TEXTS);
  const problem = useProblem();
  const cats = useCatsQuery();
  if (!cats.isError) return null;
  return (
    <ErrorState retryLabel={t.again} onRetry={() => void cats.refetch()}>
      {t.failed}: {problem(cats.error)}
    </ErrorState>
  );
}
