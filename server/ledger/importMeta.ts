import { kvGet } from "../core/kv.ts";
import { autoCategory, counterpartyIban } from "../../shared/ledger/categorize.ts";
import type { CatRule } from "../../shared/ledger/categorize.ts";
import { chooseLogicalMonth, matchTx } from "../../shared/ledger/recurring.ts";
import type { RecurringRule, Transaction, TxMeta } from "../../shared/kernel/types.ts";

/** The rules an import applies to each row. */
export interface ImportRules {
  catRules: CatRule[];
  recurringRules: RecurringRule[];
}

/**
 * Both rule lists from KV; a missing list is empty. An unreadable file throws
 * `UnreadableDataFileError` (ADR-0002 decision 6), which the API answers as a
 * `500` naming the file — not as a problem with the owner's bank statement.
 */
export function loadImportRules(): ImportRules {
  const catJson = kvGet("fdv2_cat_rules");
  const recurringJson = kvGet("fdv2_recurring_rules");
  return {
    catRules: catJson ? (JSON.parse(catJson) as CatRule[]) : [],
    recurringRules: recurringJson ? (JSON.parse(recurringJson) as RecurringRule[]) : [],
  };
}

/**
 * The sidecar an imported row starts with: the keyword category
 * (ADR-0003 decision 5) and, when a recurring rule matches, its `seriesId`,
 * logical month and `defaultCat`, which beats the keyword result
 * (ADR-0014 decision 7). `catSource` says which one won (ADR-0013 decision 9).
 *
 * The parse preview and the commit both call this, so what the owner sees
 * before importing is what gets stored — the client used to keep only the
 * category, and every rule binding the parser had computed was lost
 * (ORGME-IMPORT-BINDINGS).
 */
export function importMetaFor(tx: Transaction, rules: ImportRules): TxMeta {
  const meta: TxMeta = {
    txId: tx.txId,
    catOverride: autoCategory(
      tx.desc,
      tx._remit ?? "",
      tx._addl,
      rules.catRules,
      counterpartyIban(tx),
    ),
    catSource: "auto",
  };
  const match = matchTx(tx, rules.recurringRules);
  if (match) {
    const rule = rules.recurringRules.find((r) => r.id === match.ruleId)!;
    meta.seriesId = rule.id;
    const lm = chooseLogicalMonth(tx, rule);
    if (lm) meta.logicalMonth = lm;
    if (rule.defaultCat) {
      meta.catOverride = rule.defaultCat;
      meta.catSource = "rule";
    }
  }
  return meta;
}
