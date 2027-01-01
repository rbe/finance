import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import type { Category } from "../../shared/kernel/types.ts";
import { FALLBACK_CAT_ID, type CatRule } from "../../shared/ledger/categorize.ts";
import { invalidateLedgerData, ledgerKeys } from "../lib/ledgerApi.ts";
import { useCatRulesQuery, useSaveCatRules, useSaveCats } from "../lib/ledgerQueries.ts";
import { useRecategorize } from "./CategoryRecategorize.ts";
import { missingRules, orderByRules } from "./CategoryRules.ts";

export type CategoryFailure =
  { kind: "rulesUnavailable" } | { kind: "save" | "delete" | "backfill"; error: unknown };

function useCategoryList(cats: Category[], report: (failure: CategoryFailure | null) => void) {
  const qc = useQueryClient();
  const save = useSaveCats();
  const current = () => qc.getQueryData<Category[]>(ledgerKeys.cats()) ?? cats;
  // The server computes the budget bars and the total from this list.
  const recount = () => invalidateLedgerData(qc);
  return {
    change(next: (before: Category[]) => Category[]) {
      report(null);
      save.mutate(next(current()), {
        onSuccess: recount,
        onError: (error) => report({ kind: "save", error }),
      });
    },
    /** For a form that stores each change: it rejects, and the form shows why. */
    async store(next: (before: Category[]) => Category[]) {
      await save.mutateAsync(next(current()));
      void recount();
    },
  };
}

/**
 * Each category needs a rule, so that it can be ordered and get keywords. One
 * attempt for each visit: a failed write restores the old rules, which would
 * start the same write again without end.
 */
function useRuleBackfill(
  cats: Category[],
  rules: ReturnType<typeof useCatRulesQuery>,
  save: ReturnType<typeof useSaveCatRules>["mutate"],
  report: (failure: CategoryFailure) => void,
) {
  const attempted = useRef(false);
  useEffect(() => {
    if (!rules.isSuccess || attempted.current) return;
    const missing = missingRules(cats, rules.data);
    if (missing.length === 0) return;
    attempted.current = true;
    save([...rules.data, ...missing], {
      onError: (error) => report({ kind: "backfill", error }),
    });
  }, [cats, rules.isSuccess, rules.data, save, report]);
}

/**
 * The writes of the categories and their rules. The rules are `[]` until the
 * server answered, so no write builds on them before that: it would replace
 * every keyword rule of the owner.
 */
export function useCategoryWrites(cats: Category[]) {
  const query = useCatRulesQuery();
  const rules = query.data ?? [];
  const loaded = query.isSuccess;
  const { mutate: saveRuleList } = useSaveCatRules();
  const [failure, setFailure] = useState<CategoryFailure | null>(null);
  const { change: changeCats, store: storeCats } = useCategoryList(cats, setFailure);
  const recategorize = useRecategorize();
  useRuleBackfill(cats, query, saveRuleList, setFailure);

  const writeRules = (next: CatRule[], kind: "save" | "delete", after?: () => void) =>
    saveRuleList(next, {
      onSuccess: after,
      onError: (error) => setFailure({ kind, error }),
    });

  /** Stores changed rules, orders the categories like them, and sorts the bookings again. */
  function saveRules(next: CatRule[]) {
    setFailure(null);
    if (!loaded) return setFailure({ kind: "rulesUnavailable" });
    writeRules(next, "save", () => {
      changeCats((before) => orderByRules(before, next));
      recategorize.start();
    });
  }

  function addCategory(cat: Category) {
    changeCats((before) => [...before, cat]);
    if (!loaded) return setFailure({ kind: "rulesUnavailable" });
    if (!rules.some((rule) => rule.cat === cat.id)) {
      writeRules([...rules, { cat: cat.id, kw: [] }], "save");
    }
  }

  function updateCategory(cat: Category) {
    changeCats((before) => before.map((old) => (old.id === cat.id ? cat : old)));
  }

  /** Stores what the editor holds of one category. */
  function storeCategory(id: string, next: (before: Category) => Category) {
    return storeCats((before) => before.map((old) => (old.id === id ? next(old) : old)));
  }

  /** `false` when nothing was deleted. The fallback category catches the rest, so it stays. */
  function deleteCategory(id: string): boolean {
    if (id === FALLBACK_CAT_ID) return false;
    if (!loaded) {
      setFailure({ kind: "rulesUnavailable" });
      return false;
    }
    changeCats((before) => before.filter((cat) => cat.id !== id));
    const remaining = rules.filter((rule) => rule.cat !== id);
    if (remaining.length !== rules.length) writeRules(remaining, "delete");
    return true;
  }

  return {
    rules,
    loaded,
    rulesFailed: query.isError,
    reloadRules: () => void query.refetch(),
    failure,
    recategorize,
    saveRules,
    addCategory,
    updateCategory,
    storeCategory,
    deleteCategory,
  };
}

export type CategoryWrites = ReturnType<typeof useCategoryWrites>;
