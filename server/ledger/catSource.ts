import { kvGet } from "../core/kv.ts";
import { listTxMonths, readTxMonth } from "./tx.ts";
import { readMetaMonth, writeMetaMonth } from "./meta.ts";
import { autoCategory, counterpartyIban } from "../../shared/ledger/categorize.ts";
import type { CatRule } from "../../shared/ledger/categorize.ts";
import type { CatSource, RecurringRule, Transaction, TxMeta } from "../../shared/kernel/types.ts";
import { logFailure } from "../core/logFailure.ts";

/**
 * Who most likely set a category written before `TxMeta.catSource` existed
 * (ORGME-CAT-PROVENANCE), judged against the rules on disk:
 *
 * - the `defaultCat` of the recurring rule the row is bound to → `"rule"`
 *   (checked first: at import a rule's category beats the keyword result);
 * - the keyword rules' result → `"auto"`;
 * - anything else → `"manual"`. Only the owner, or keyword rules that have
 *   changed since, can have set it, and keeping it is the safe side: a
 *   `"manual"` category is never recomputed.
 *
 * A manual pick that equals the keyword result is indistinguishable from an
 * automatic one and comes out `"auto"`.
 */
export function inferCatSource(
  tx: Transaction,
  meta: TxMeta,
  catRules: CatRule[],
  recurringRules: RecurringRule[],
): CatSource {
  if (meta.seriesId) {
    const rule = recurringRules.find((r) => r.id === meta.seriesId);
    if (rule && rule.defaultCat === meta.catOverride) return "rule";
  }
  const keywordCat = autoCategory(
    tx.desc,
    tx._remit ?? "",
    tx._addl,
    catRules,
    counterpartyIban(tx),
  );
  return keywordCat === meta.catOverride ? "auto" : "manual";
}

/** A KV list, or `null` when it is not an array (a hand edit gone wrong). */
function readRuleList<T>(key: string): T[] | null {
  const raw = kvGet(key);
  if (raw === undefined) return [];
  const value: unknown = JSON.parse(raw);
  return Array.isArray(value) ? (value as T[]) : null;
}

/**
 * Give every category that has no `catSource` one, by `inferCatSource`.
 *
 * Runs at startup, before any request can change a rule, so the first start
 * after the field was added judges the old categories against the keyword
 * rules that produced them. Rows that already carry a `catSource` are left
 * alone, so after that it only reads.
 *
 * Nothing is labelled when either rule list cannot be read — a wrong `"auto"`
 * would let the next keyword edit overwrite the owner's category. A month
 * that cannot be read is skipped. Both are logged, stay unlabelled (which the
 * recategorise route treats as not automatic) and are retried on the next
 * start. Returns the number of rows labelled.
 */
export function labelCategorySources(): number {
  let lists: [CatRule[] | null, RecurringRule[] | null];
  try {
    lists = [
      readRuleList<CatRule>("fdv2_cat_rules"),
      readRuleList<RecurringRule>("fdv2_recurring_rules"),
    ];
  } catch (e) {
    logFailure("[ledger] Category origins not labelled, rules unreadable", e);
    return 0;
  }
  const [catRules, recurringRules] = lists;
  if (catRules === null || recurringRules === null) {
    console.error("[ledger] Category origins not labelled: a rule list is not an array");
    return 0;
  }

  let labelled = 0;
  for (const month of listTxMonths()) {
    try {
      const txById = new Map((readTxMonth(month) as Transaction[]).map((t) => [t.txId, t]));
      const metas = readMetaMonth(month);
      let changed = false;
      const next = metas.map((m) => {
        const tx = txById.get(m.txId);
        if (m.catOverride === undefined || m.catSource !== undefined || !tx) return m;
        changed = true;
        labelled++;
        return {
          ...m,
          catSource: inferCatSource(tx, m, catRules, recurringRules),
        };
      });
      if (changed) writeMetaMonth(month, next);
    } catch (e) {
      logFailure(`[ledger] Category origins in ${month} not labelled`, e);
    }
  }
  if (labelled > 0) {
    console.log(`[ledger] Labelled the origin of ${labelled} categories`);
  }
  return labelled;
}
