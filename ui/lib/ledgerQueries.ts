import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ledgerKeys, useLedgerApi } from "./ledgerApi.ts";
import type { Category } from "../../shared/kernel/types.ts";
import type { CatRule } from "../../shared/ledger/categorize.ts";

// ── Shared ledger queries ────────────────────────────────────────────────────
//
// Categories and keyword rules are KV documents the client edits directly (the
// category editor is the only writer). They were `App` state prop-drilled into
// every view; now every view reads them from the same cache entry.

/**
 * Categories from `fdv2_cats` as a whole query. Views that must tell "not
 * loaded yet" from "genuinely absent" need the status, not just the `[]`
 * fallback — `KategorieDetail` would otherwise flash "Keine Kategorie
 * ausgewählt" on every cold load of a deep link.
 */
export function useCatsQuery() {
  const api = useLedgerApi();
  return useQuery({
    queryKey: ledgerKeys.cats(),
    queryFn: api.cats.get,
  });
}

/** Categories from `fdv2_cats` — the join source for icons, colours, budgets. */
export function useCats(): Category[] {
  return useCatsQuery().data ?? [];
}

/**
 * Persist the whole category list. Optimistic so the editor stays as
 * immediate as the old `setCats` local state; rolls back and reports the
 * German error when the write rejects (`store.set` never resolves on failure).
 */
export function useSaveCats() {
  const api = useLedgerApi();
  const qc = useQueryClient();
  return useMutation({
    // The caller shows the failure, so the page does not show it a second time.
    meta: { errorHandledLocally: true },
    mutationFn: api.cats.set,
    onMutate: async (next: Category[]) => {
      await qc.cancelQueries({ queryKey: ledgerKeys.cats() });
      const previous = qc.getQueryData<Category[]>(ledgerKeys.cats());
      qc.setQueryData(ledgerKeys.cats(), next);
      return { previous };
    },
    onError: (_err, _next, ctx) => {
      if (ctx?.previous) qc.setQueryData(ledgerKeys.cats(), ctx.previous);
    },
    onSettled: () => qc.invalidateQueries({ queryKey: ledgerKeys.cats() }),
  });
}

/**
 * Keyword rules from `fdv2_cat_rules` (auto-categorisation order + keywords).
 * Returns the whole query: callers that *write* a merged list must know
 * whether the read actually finished, or they would overwrite real rules with
 * a list built from an empty placeholder.
 */
export function useCatRulesQuery() {
  const api = useLedgerApi();
  return useQuery({
    queryKey: ledgerKeys.catRules(),
    queryFn: api.catRules.get,
  });
}

export function useSaveCatRules() {
  const api = useLedgerApi();
  const qc = useQueryClient();
  return useMutation({
    meta: { errorHandledLocally: true },
    mutationFn: api.catRules.set,
    onMutate: async (next: CatRule[]) => {
      await qc.cancelQueries({ queryKey: ledgerKeys.catRules() });
      const previous = qc.getQueryData<CatRule[]>(ledgerKeys.catRules());
      qc.setQueryData(ledgerKeys.catRules(), next);
      return { previous };
    },
    onError: (_err, _next, ctx) => {
      if (ctx?.previous) qc.setQueryData(ledgerKeys.catRules(), ctx.previous);
    },
    onSettled: () => qc.invalidateQueries({ queryKey: ledgerKeys.catRules() }),
  });
}
