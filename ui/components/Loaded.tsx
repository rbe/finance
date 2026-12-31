import { ErrorState } from "@rbe/orgme-ui";
import type { UseQueryResult } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { useTexts, type Language } from "../language.ts";
import { useProblem } from "../lib/http.ts";

const de = { loading: "Wird geladen…", failed: "Nicht geladen", again: "Erneut laden" };
const TEXTS: Record<Language, typeof de> = {
  de,
  en: { loading: "Loading…", failed: "Not loaded", again: "Load again" },
};

interface LoadedProps<T> {
  query: UseQueryResult<T>;
  children: (data: T) => ReactNode;
}

/**
 * What a query of the page answers. While it loads, a text says so. When it
 * fails, the reason shows with a control that loads again (ADR-0026 decision 8).
 */
export function Loaded<T>({ query, children }: LoadedProps<T>) {
  const t = useTexts(TEXTS);
  const problem = useProblem();
  return (
    <>
      {query.isError && (
        <ErrorState retryLabel={t.again} onRetry={() => void query.refetch()}>
          {t.failed}: {problem(query.error)}
        </ErrorState>
      )}
      {query.isPending && <p role="status">{t.loading}</p>}
      {query.data !== undefined && children(query.data)}
    </>
  );
}
