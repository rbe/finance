import type { SubsystemPageProps } from "@rbe/orgme-contract";
import { QueryClientProvider } from "@tanstack/react-query";
import { Suspense, useMemo, useState, type ComponentType } from "react";
import { FailedWrites } from "./components/FailedWrites.tsx";
import { initialLanguage, LanguageProvider } from "./language.ts";
import { createLedgerApi, LedgerApiProvider } from "./lib/ledgerApi.ts";
import { financeQueryClient } from "./lib/queryClient.ts";

const LOADING = { de: "Wird geladen…", en: "Loading…" };

/**
 * A view as a page of the UI package (rule 9 of rbe/orgme-contract): with the
 * API below `apiBase`, in the language of the shell, and with its own cache.
 * Without the prop `language`, the page has the language of the own application.
 */
export function financePage(View: ComponentType): ComponentType<SubsystemPageProps> {
  function FinancePage({ apiBase, language }: SubsystemPageProps) {
    const [own] = useState(initialLanguage);
    const shown = language ?? own;
    const api = useMemo(() => createLedgerApi(apiBase), [apiBase]);
    return (
      <QueryClientProvider client={financeQueryClient}>
        <LedgerApiProvider value={api}>
          <LanguageProvider value={shown}>
            <div lang={shown} className="fin">
              <Suspense fallback={<p role="status">{LOADING[shown]}</p>}>
                <View />
              </Suspense>
              <FailedWrites />
            </div>
          </LanguageProvider>
        </LedgerApiProvider>
      </QueryClientProvider>
    );
  }
  return FinancePage;
}
