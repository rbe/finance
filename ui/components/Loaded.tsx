import { ErrorState } from "@rbe/orgme-ui";
import type { UseQueryResult } from "@tanstack/react-query";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { useTexts, type Language } from "../language.ts";
import { useProblem } from "../lib/http.ts";

const de = { loading: "Wird geladen…", failed: "Nicht geladen", again: "Erneut laden" };
const TEXTS: Record<Language, typeof de> = {
  de,
  en: { loading: "Loading…", failed: "Not loaded", again: "Load again" },
};

/** The first element after the marker that is shown. */
function shownAfter(marker: Element): HTMLElement | null {
  let element = marker.nextElementSibling;
  while (element instanceof HTMLElement && element.hidden) element = element.nextElementSibling;
  return element as HTMLElement | null;
}

/** Focuses an element that is no control, only for as long as it has the focus. */
function focusContent(element: HTMLElement) {
  if (!element.matches("a[href], button, input, select, textarea, [tabindex]")) {
    element.tabIndex = -1;
    element.addEventListener("blur", () => element.removeAttribute("tabindex"), { once: true });
  }
  element.focus();
}

/**
 * The retry button goes away with the focus on it. After the data arrives, the
 * focus moves to it. A hidden marker finds it, because a wrapper would change
 * the grid of the page.
 */
function useFocusAfterRetry<T>(query: UseQueryResult<T>) {
  const marker = useRef<HTMLSpanElement>(null);
  const waiting = useRef(false);
  const [retried, setRetried] = useState(false);
  const loaded = query.data !== undefined && !query.isError && !query.isFetching;
  useEffect(() => {
    if (!loaded || !waiting.current || !marker.current) return;
    waiting.current = false;
    // The owner may be somewhere else by now.
    if (document.activeElement && document.activeElement !== document.body) return;
    const content = shownAfter(marker.current);
    if (content) focusContent(content);
  }, [loaded]);
  const retry = () => {
    waiting.current = true;
    setRetried(true);
    void query.refetch();
  };
  return { marker, retried, retry };
}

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
  const { marker, retried, retry } = useFocusAfterRetry(query);
  return (
    <>
      {query.isError && (
        <ErrorState retryLabel={t.again} onRetry={retry}>
          {t.failed}: {problem(query.error)}
        </ErrorState>
      )}
      {query.isPending && <p role="status">{t.loading}</p>}
      {retried && <span ref={marker} hidden />}
      {query.data !== undefined && children(query.data)}
    </>
  );
}
