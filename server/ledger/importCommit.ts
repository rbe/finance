import { readMetaMonth, writeMetaMonth } from "./meta.ts";
import { MONTH_RE, validateNewTx, type Validated } from "./txValidate.ts";
import { deleteTxsFromMonth, readTxMonth, writeTxMonth } from "./tx.ts";
import { importMetaFor, type ImportRules } from "./importMeta.ts";
import { publicServerErrorMessage } from "../core/errorHandler.ts";
import type {
  ImportCommitRequest,
  ImportCommitResponse,
  MonthKey,
  Transaction,
  TxMeta,
} from "../../shared/kernel/types.ts";
import { logFailure } from "../core/logFailure.ts";

/**
 * `POST /api/import/commit` (ADR-0003 decision 6). The import used to be
 * merged in the browser: per month it read the file and its sidecar, appended
 * the new rows and wrote both back with whole-month `PUT`s. That kept only
 * each row's category — every recurring-rule binding and logical month the
 * parser had computed was dropped (ORGME-IMPORT-BINDINGS) — and an edit to the
 * same month between the read and the write was lost.
 *
 * Here each month is merged in one synchronous step, so nothing interleaves.
 */

const isPlainObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

/**
 * Validate the body. Rows are checked like `POST /api/tx/:month` bodies
 * against their own month; errors name the row by position only, since its
 * fields come from the owner's bank statement (`/r-privacy`).
 */
export function validateImportCommit(body: unknown): Validated<Required<ImportCommitRequest>> {
  if (!isPlainObject(body) || !Array.isArray(body.transactions))
    return { ok: false, error: "transactions (Array von Buchungen) erwartet" };
  const remove = validateRemove(body.remove);
  if (!remove.ok) return remove;
  if (body.transactions.length === 0 && remove.value.length === 0)
    return { ok: false, error: "Keine Buchungen zum Importieren" };

  const transactions: Transaction[] = [];
  for (const [i, row] of body.transactions.entries()) {
    const date = isPlainObject(row) ? row.date : undefined;
    const month = (typeof date === "string" ? date.slice(0, 7) : "") as MonthKey;
    const checked = validateNewTx(row, month);
    if (!checked.ok) return { ok: false, error: `Buchung ${i + 1}: ${checked.error}` };
    transactions.push(checked.value);
  }

  const picks = body.picks ?? {};
  if (!isPlainObject(picks))
    return { ok: false, error: "picks muss ein Objekt txId → Kategorie sein" };
  for (const cat of Object.values(picks)) {
    if (typeof cat !== "string" || cat.length === 0)
      return { ok: false, error: "picks: jede Kategorie muss ein Text sein" };
  }

  return {
    ok: true,
    value: {
      transactions,
      picks: picks as Record<string, string>,
      remove: remove.value,
    },
  };
}

/** `remove`: absent, or `{ month, txId }` pairs (ADR-0021 decision 7). */
function validateRemove(remove: unknown): Validated<Required<ImportCommitRequest>["remove"]> {
  if (remove === undefined) return { ok: true, value: [] };
  const error = "remove muss eine Liste von { month, txId } sein";
  if (!Array.isArray(remove)) return { ok: false, error };
  const value: Required<ImportCommitRequest>["remove"] = [];
  for (const r of remove) {
    if (
      !isPlainObject(r) ||
      typeof r.month !== "string" ||
      !MONTH_RE.test(r.month) ||
      typeof r.txId !== "string" ||
      r.txId.length === 0
    )
      return { ok: false, error };
    value.push({ month: r.month as MonthKey, txId: r.txId });
  }
  return { ok: true, value };
}

/**
 * Append the rows a month does not have yet (dedup by `txId`) and give each
 * its sidecar: `importMetaFor` with the current rules, and the owner's pick
 * from the preview as a `"manual"` category (ADR-0013 decision 9).
 *
 * The sidecar is written before the month. If the month write then fails,
 * the rows are still missing, so committing again writes both; the reverse
 * order left rows on disk whose categories a retry would never write, since
 * it skips rows that exist.
 *
 * A month that fails is reported in `failures` and the others are written:
 * the preview can be committed again, and only what is missing is added.
 */
export function commitImport(
  { transactions, picks, remove }: Required<ImportCommitRequest>,
  rules: ImportRules,
): ImportCommitResponse {
  const { added, skipped, failures } = addImportedRows(transactions, picks, rules);
  const removed = removeCancelledRows(remove, failures);
  return { added, skipped, removed, failures };
}

/**
 * Delete the stored rows the bank cancelled (ADR-0021 decision 7), each with
 * its sidecar entry. Runs after the additions, so a row that one file of the
 * import lists as booked and another as cancelled ends deleted. A row that is
 * no longer stored is not counted; a month that fails goes to `failures`.
 */
function removeCancelledRows(
  remove: Required<ImportCommitRequest>["remove"],
  failures: ImportCommitResponse["failures"],
): number {
  const byMonth = new Map<MonthKey, Set<string>>();
  for (const { month, txId } of remove)
    byMonth.set(month, (byMonth.get(month) ?? new Set()).add(txId));
  let removed = 0;
  for (const [month, txIds] of byMonth) {
    try {
      removed += deleteTxsFromMonth(month, txIds);
    } catch (e) {
      logFailure(`[import] removal in ${month} failed`, e);
      failures.push({ month, error: publicServerErrorMessage(e) });
    }
  }
  return removed;
}

function addImportedRows(
  transactions: Transaction[],
  picks: Record<string, string>,
  rules: ImportRules,
): Omit<ImportCommitResponse, "removed"> {
  const byMonth = new Map<MonthKey, Transaction[]>();
  const seen = new Set<string>();
  let skipped = 0;
  for (const t of transactions) {
    // The same booking in two files of one import has one content-derived
    // `txId` (ADR-0013); keep the first.
    if (seen.has(t.txId)) {
      skipped++;
      continue;
    }
    seen.add(t.txId);
    const month = t.date.slice(0, 7) as MonthKey;
    const list = byMonth.get(month);
    if (list) list.push(t);
    else byMonth.set(month, [t]);
  }

  let added = 0;
  const failures: ImportCommitResponse["failures"] = [];
  for (const [month, rows] of [...byMonth].sort(([a], [b]) => a.localeCompare(b))) {
    try {
      const existing = readTxMonth(month) as Transaction[];
      const have = new Set(existing.map((t) => t.txId));
      const fresh = rows.filter((t) => !have.has(t.txId));
      skipped += rows.length - fresh.length;
      if (fresh.length === 0) continue;

      const metas = new Map<string, TxMeta>(readMetaMonth(month).map((m) => [m.txId, m]));
      for (const t of fresh) {
        const meta = importMetaFor(t, rules);
        const pick = picks[t.txId];
        if (pick !== undefined) {
          meta.catOverride = pick;
          meta.catSource = "manual";
        }
        // An entry already there was left by an earlier commit that failed
        // before the month write: keep what the owner added (notes), but the
        // binding is this computation's alone.
        const next: TxMeta = { ...metas.get(t.txId), ...meta };
        if (meta.seriesId === undefined) delete next.seriesId;
        if (meta.logicalMonth === undefined) delete next.logicalMonth;
        metas.set(t.txId, next);
      }
      writeMetaMonth(month, [...metas.values()]);
      writeTxMonth(month, [...existing, ...fresh]);
      added += fresh.length;
    } catch (e) {
      logFailure(`[import] commit of ${month} failed`, e);
      failures.push({ month, error: publicServerErrorMessage(e) });
    }
  }

  return { added, skipped, failures };
}
