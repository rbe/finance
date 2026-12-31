import { Router } from "express";
import type { NextFunction, Request, Response } from "express";
import { kvGet } from "../core/kv.ts";
import { listTxMonths, readTxMonth } from "./tx.ts";
import { readMetaMap, writeMetaMonth } from "./meta.ts";
import { autoCategory, counterpartyIban } from "../../shared/ledger/categorize.ts";
import type { CatRule } from "../../shared/ledger/categorize.ts";
import type { Transaction, TxMeta } from "../../shared/kernel/types.ts";

export const recategorizeRouter = Router();

export interface RecategorizeResult {
  updated: number;
  months: number;
  kept: number;
}

/**
 * The work of `POST /api/recategorize`: reads the rules from KV and recomputes
 * `catOverride` in every month's meta sidecar. Bank tx files are not modified
 * (ADR-0013). Only categories the keyword rules set (`catSource: "auto"`) and
 * rows with no category are recomputed; one the owner picked, a recurring rule
 * set, or of unknown origin is kept (ORGME-CAT-PROVENANCE). The assistant's
 * `recategorize_bookings` tool calls it too.
 */
export function recategorizeAll(): RecategorizeResult {
  const rulesJson = kvGet("fdv2_cat_rules");
  const rules: CatRule[] = rulesJson ? (JSON.parse(rulesJson) as CatRule[]) : [];

  const months = listTxMonths();
  let updated = 0;
  let kept = 0;

  for (const month of months) {
    const txs = readTxMonth(month) as Transaction[];
    const existing = readMetaMap(month);
    const rewritten: TxMeta[] = [];
    let changed = false;
    for (const tx of txs) {
      const prev = existing.get(tx.txId);
      if (prev?.catOverride !== undefined && prev.catSource !== "auto") {
        kept++;
        rewritten.push(prev);
        continue;
      }
      const newCat = autoCategory(tx.desc, tx._remit ?? "", tx._addl, rules, counterpartyIban(tx));
      if (prev?.catOverride !== newCat) {
        updated++;
        changed = true;
      }
      rewritten.push({
        ...(prev ?? { txId: tx.txId }),
        txId: tx.txId,
        catOverride: newCat,
        catSource: "auto",
      });
    }
    // Preserve any meta entries whose tx no longer exists (defensive).
    for (const m of existing.values()) {
      if (!txs.some((t) => t.txId === m.txId)) rewritten.push(m);
    }
    if (changed) writeMetaMonth(month, rewritten);
  }

  return { updated, months: months.length, kept };
}

// POST /api/recategorize
// Body: (none). Returns: { updated: number, months: number, kept: number }
recategorizeRouter.post("/", (_req: Request, res: Response, next: NextFunction) => {
  console.log("Running recategorize...");
  try {
    res.json(recategorizeAll());
  } catch (e) {
    // A failed read or write quotes paths under the data root, and the client
    // shows a mutation's error verbatim. The global handler logs the detail
    // and answers generic copy (ADR-0004 decision 10).
    next(e);
  }
});
