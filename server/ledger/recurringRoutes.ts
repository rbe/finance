import { Router } from "express";
import type { Request, Response } from "express";
import { kvGet, kvSet } from "../core/kv.ts";
import { listTxMonths, readTxMonth } from "./tx.ts";
import { readMetaMap, writeMetaMonth } from "./meta.ts";
import { keywordCategory } from "../../shared/ledger/categorize.ts";
import type { CatRule } from "../../shared/ledger/categorize.ts";
import {
  normalizeKey,
  matchTx,
  chooseLogicalMonth,
  detectRecurring,
  daySpreadWithinPeriod,
  hasSeveralBookingsPerPeriod,
} from "../../shared/ledger/recurring.ts";
import { isDateKey, weekdayOfKey } from "../../shared/kernel/dateKey.ts";
import type {
  Transaction,
  TxMeta,
  TxRow,
  RecurringRule,
  RecurringSchedule,
  LogicalMonthPolicy,
  MonthKey,
} from "../../shared/kernel/types.ts";

export const recurringRouter = Router();

// ── Rule storage helpers ─────────────────────────────────────────────────────

export function loadRules(): RecurringRule[] {
  const raw = kvGet("fdv2_recurring_rules");
  if (!raw) return [];
  try {
    return JSON.parse(raw) as RecurringRule[];
  } catch {
    return [];
  }
}
function saveRules(rules: RecurringRule[]): void {
  kvSet("fdv2_recurring_rules", JSON.stringify(rules));
}

/**
 * A Dauerauftrag rule addressed by id is no longer stored. `Abos.tsx` keeps the
 * rule editor open over a cached list, so saving or deleting a rule another
 * window already removed puts this text in its `InlineAlert` — German per
 * ADR-0004 decision 4. The `rematch` route below still has no client caller at all
 * and keeps its English string.
 */
const RULE_GONE = "Regel nicht gefunden — vermutlich zwischenzeitlich gelöscht";

function makeRuleId(): string {
  return `rule_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

function isSchedule(s: unknown): s is RecurringSchedule {
  if (!s || typeof s !== "object") return false;
  const k = (s as { kind?: string }).kind;
  return k === "weekly" || k === "monthly" || k === "quarterly" || k === "yearly";
}

function isPolicy(p: unknown): p is LogicalMonthPolicy {
  return p === "calendar" || p === "scheduledMonth" || p === "nearestMonth";
}

/**
 * Validation copy for `POST /api/recurring/rules`. **Deliberately English:**
 * that route has no client caller at all — `ledgerApi.recurring` exposes only
 * `rules` (GET), `ruleFromDetection`, `updateRule` and `deleteRule`, so no
 * `useMutation` can reach it and the global `MutationCache.onError` never sees
 * these strings. They are dev/API-only per ADR-0004 decision 4. Translate them the
 * day a view posts a hand-built rule.
 */
function validateRuleInput(body: Partial<RecurringRule>): string | null {
  if (typeof body.label !== "string" || !body.label.trim()) return "label required";
  if (body.direction !== "income" && body.direction !== "expense")
    return "direction must be income|expense";
  if (typeof body.defaultCat !== "string") return "defaultCat required";
  if (!isSchedule(body.schedule)) return "schedule invalid";
  if (!isPolicy(body.logicalMonthPolicy)) return "logicalMonthPolicy invalid";
  if (typeof body.startMonth !== "string") return "startMonth required";
  if (!body.match || typeof body.match !== "object") return "match required";
  const m = body.match;
  if (typeof m.expectedAmountCents !== "number")
    return "match.expectedAmountCents required (integer cents, ADR-0016)";
  if (!Number.isInteger(m.expectedAmountCents))
    return "match.expectedAmountCents must be an integer number of cents";
  if (typeof m.amountTolerancePct !== "number") return "match.amountTolerancePct required";
  if (typeof m.dateTolerance !== "number") return "match.dateTolerance required";
  if (m.amountIsPeriodSum !== undefined && typeof m.amountIsPeriodSum !== "boolean")
    return "match.amountIsPeriodSum must be a boolean";
  return null;
}

/**
 * The keyword rules. A route reads them before it saves its recurring rule,
 * so a file that cannot be read changes nothing.
 */
function loadCatRules(): CatRule[] {
  const raw = kvGet("fdv2_cat_rules");
  const rules: unknown = raw ? JSON.parse(raw) : [];
  if (!Array.isArray(rules)) throw new Error("fdv2_cat_rules is not a list");
  return rules as CatRule[];
}

/**
 * The sidecar of a booking that no recurring rule holds any more: without the
 * binding, and with the category of the keywords in place of the category of
 * the rule (ADR-0013 decision 9). The owner's pick stays.
 */
function releasedFromRule(tx: Transaction, prev: TxMeta, catRules: CatRule[]): TxMeta {
  const next: TxMeta = { ...prev, txId: tx.txId };
  delete next.seriesId;
  delete next.logicalMonth;
  if (next.catSource === "rule") {
    next.catOverride = keywordCategory(tx, catRules);
    next.catSource = "auto";
  }
  return next;
}

// ── Rematch helper: walk every month, write seriesId + logicalMonth to meta ──

function rematchAllMonths(
  rules: RecurringRule[],
  catRules: CatRule[],
  onlyRuleId?: string,
): number {
  const months = listTxMonths();
  let updated = 0;
  for (const month of months) {
    const txs = readTxMonth(month) as Transaction[];
    const metas = readMetaMap(month);
    let changed = false;
    for (const tx of txs) {
      const prev = metas.get(tx.txId);
      if (onlyRuleId && prev?.seriesId && prev.seriesId !== onlyRuleId) continue;
      // Idempotency: if already bound to a series and that series still exists
      // and still matches, leave alone unless this is a targeted rematch.
      const m = matchTx(tx, rules);
      if (!m) {
        // A rule category without a binding: its rule was deleted, or an
        // earlier version released the booking and kept the category.
        if (prev && (prev.seriesId || prev.catSource === "rule")) {
          metas.set(tx.txId, releasedFromRule(tx, prev, catRules));
          updated++;
          changed = true;
        }
        continue;
      }
      const rule = rules.find((r) => r.id === m.ruleId)!;
      const lm = chooseLogicalMonth(tx, rule);
      const next: TxMeta = {
        ...(prev ?? { txId: tx.txId }),
        txId: tx.txId,
        seriesId: rule.id,
      };
      // The rule's category replaces an unset, automatic, or earlier rule
      // category, so a changed `defaultCat` reaches the rows bound to it
      // (ORGME-RULE-DEFAULTCAT) and the rule beats the keyword result, as at
      // import. The owner's pick stays, and so does a category without
      // `catSource`, which counts as not automatic (ADR-0013 decision 9).
      if (
        next.catOverride === undefined ||
        next.catSource === "auto" ||
        next.catSource === "rule"
      ) {
        next.catOverride = rule.defaultCat;
        next.catSource = "rule";
      }
      if (lm) next.logicalMonth = lm;
      else delete next.logicalMonth;
      if (
        prev?.seriesId !== next.seriesId ||
        prev?.logicalMonth !== next.logicalMonth ||
        prev?.catOverride !== next.catOverride ||
        prev?.catSource !== next.catSource
      ) {
        updated++;
        changed = true;
      }
      metas.set(tx.txId, next);
    }
    if (changed) writeMetaMonth(month, [...metas.values()]);
  }
  return updated;
}

function clearSeriesBinding(ruleId: string): void {
  const months = listTxMonths();
  for (const month of months) {
    const metas = readMetaMap(month);
    let changed = false;
    for (const [txId, m] of metas) {
      if (m.seriesId !== ruleId) continue;
      const next: TxMeta = { ...m, txId };
      delete next.seriesId;
      delete next.logicalMonth;
      delete next.hiddenFromStats;
      delete next.hiddenReason;
      metas.set(txId, next);
      changed = true;
    }
    if (changed) writeMetaMonth(month, [...metas.values()]);
  }
}

/** The Abo keys the owner ignores (`fdv2_abo_ignored`). */
export function readAboIgnored(): string[] {
  const raw = kvGet("fdv2_abo_ignored");
  return raw ? (JSON.parse(raw) as string[]) : [];
}

/** Sets the explicit state of one Abo key; returns the stored list. */
export function setAboIgnored(key: string, ignored: boolean): string[] {
  const list = readAboIgnored().filter((k) => k !== key);
  if (ignored) list.push(key);
  kvSet("fdv2_abo_ignored", JSON.stringify(list));
  return list;
}

/** A key or an id of the body: a text that is not empty and not longer than a bank text. */
const isName = (value: unknown): value is string =>
  typeof value === "string" && value !== "" && value.length <= 500;

const KEY_ERROR = "key fehlt — bitte ein Abo auswählen";

// POST /api/recurring/ignore  { key: string }
// Toggles the key in the fdv2_abo_ignored list.
recurringRouter.post("/ignore", (req: Request, res: Response) => {
  const { key } = req.body as { key?: unknown };
  if (!isName(key)) return void res.status(400).json({ error: KEY_ERROR });

  const wasIgnored = readAboIgnored().includes(key);
  const ignored = setAboIgnored(key, !wasIgnored);
  res.json({ ignored, active: !wasIgnored });
});

/**
 * For every tx whose normalised desc matches `key`, sets the meta sidecar
 * `catOverride` to `catId`. Bank tx files are not modified (ADR-0013). The
 * owner picked the category, so it is `catSource: "manual"` — also on rows
 * that already had it — and no keyword edit changes it afterwards
 * (ORGME-CAT-PROVENANCE). `updated` counts the rows whose category changed.
 */
export function recategorizeAbo(key: string, catId: string): number {
  const months = listTxMonths();
  let updated = 0;

  for (const month of months) {
    const txs = readTxMonth(month) as Transaction[];
    const existing = readMetaMap(month);
    let changed = false;
    for (const tx of txs) {
      if (normalizeKey(tx.desc) !== key) continue;
      const prev = existing.get(tx.txId);
      if (prev?.catOverride === catId && prev.catSource === "manual") continue;
      existing.set(tx.txId, {
        ...(prev ?? { txId: tx.txId }),
        txId: tx.txId,
        catOverride: catId,
        catSource: "manual",
      });
      if (prev?.catOverride !== catId) updated++;
      changed = true;
    }
    if (changed) {
      const arr: TxMeta[] = [...existing.values()];
      writeMetaMonth(month, arr);
    }
  }
  return updated;
}

// POST /api/recurring/recategorize  { key: string, catId: string }
recurringRouter.post("/recategorize", (req: Request, res: Response) => {
  const { key, catId } = req.body as { key?: unknown; catId?: unknown };
  if (!isName(key) || !isName(catId))
    return void res.status(400).json({
      error: "key und catId fehlen — bitte Abo und Kategorie auswählen",
    });

  res.json({ updated: recategorizeAbo(key, catId) });
});

/** Sets or clears (`null`) the cancellation-reminder date of one Abo key. */
export function setAboReminder(key: string, date: string | null): void {
  const raw = kvGet("fdv2_abo_reminders");
  const reminders: Record<string, string> = raw ? (JSON.parse(raw) as Record<string, string>) : {};

  if (date) reminders[key] = date;
  else delete reminders[key];

  kvSet("fdv2_abo_reminders", JSON.stringify(reminders));
}

// POST /api/recurring/reminder  { key: string, date: string | null }
// Sets or clears the cancellation-reminder date for a recurring item.
recurringRouter.post("/reminder", (req: Request, res: Response) => {
  const { key, date = null } = req.body as { key?: unknown; date?: unknown };
  if (!isName(key)) return void res.status(400).json({ error: KEY_ERROR });
  if (date !== null && !isDateKey(date))
    return void res.status(400).json({ error: "Datum muss das Format YYYY-MM-DD haben" });

  setAboReminder(key, date);
  res.json({ key, date });
});

// ── Rule CRUD (ADR-0014) ─────────────────────────────────────────────────────

// GET /api/recurring/rules → RecurringRule[]
recurringRouter.get("/rules", (_req: Request, res: Response) => {
  res.json(loadRules());
});

// POST /api/recurring/rules  body: Omit<RecurringRule,'id'> → RecurringRule
recurringRouter.post("/rules", (req: Request, res: Response) => {
  const body = req.body as Partial<RecurringRule>;
  const err = validateRuleInput(body);
  if (err) return void res.status(400).json({ error: err });
  const rule: RecurringRule = {
    id: makeRuleId(),
    label: body.label!.trim(),
    direction: body.direction!,
    defaultCat: body.defaultCat!,
    match: {
      counterpartyIban: body.match!.counterpartyIban || undefined,
      counterpartyName: body.match!.counterpartyName || undefined,
      descKey: body.match!.descKey || undefined,
      expectedAmountCents: body.match!.expectedAmountCents,
      amountTolerancePct: body.match!.amountTolerancePct,
      dateTolerance: body.match!.dateTolerance,
      amountIsPeriodSum: body.match!.amountIsPeriodSum || undefined,
    },
    schedule: body.schedule!,
    active: body.active ?? true,
    startMonth: body.startMonth!,
    endMonth: body.endMonth || undefined,
    logicalMonthPolicy: body.logicalMonthPolicy!,
    deduplicateStats: body.deduplicateStats ?? true,
    projectFuture: body.projectFuture ?? false,
  };
  const catRules = loadCatRules();
  const rules = loadRules();
  rules.push(rule);
  saveRules(rules);
  rematchAllMonths(rules, catRules, rule.id);
  res.json(rule);
});

/** An emptied field of a form comes as "" or `false`, and a rule does not keep it. */
function withoutEmptyFields(match: RecurringRule["match"]): RecurringRule["match"] {
  return {
    ...match,
    counterpartyIban: match.counterpartyIban || undefined,
    counterpartyName: match.counterpartyName || undefined,
    descKey: match.descKey || undefined,
    amountIsPeriodSum: match.amountIsPeriodSum || undefined,
  };
}

/**
 * Merges `patch` into the rule `id` (never its id), saves, and binds the
 * matching bookings again. `null` when no such rule is stored.
 */
export function updateRecurringRule(
  id: string,
  patch: Partial<RecurringRule>,
): RecurringRule | null {
  const rules = loadRules();
  const idx = rules.findIndex((r) => r.id === id);
  if (idx < 0) return null;
  const next: RecurringRule = {
    ...rules[idx],
    ...patch,
    id, // never let client change id
    match: withoutEmptyFields({ ...rules[idx].match, ...(patch.match ?? {}) }),
  };
  const catRules = loadCatRules();
  rules[idx] = next;
  saveRules(rules);
  rematchAllMonths(rules, catRules, id);
  return next;
}

/**
 * Deletes the rule `id` and clears its bindings from the sidecars. Each of its
 * bookings goes to another rule that matches, or gets the category of the
 * keywords. `false` when no such rule is stored.
 */
export function deleteRecurringRule(id: string): boolean {
  const rules = loadRules();
  const next = rules.filter((r) => r.id !== id);
  if (next.length === rules.length) return false;
  const catRules = loadCatRules();
  saveRules(next);
  clearSeriesBinding(id);
  rematchAllMonths(next, catRules, id);
  return true;
}

// PATCH /api/recurring/rules/:id  body: Partial<RecurringRule>
recurringRouter.patch("/rules/:id", (req: Request, res: Response) => {
  const id = String(req.params.id);
  const next = updateRecurringRule(id, req.body as Partial<RecurringRule>);
  if (!next) return void res.status(404).json({ error: RULE_GONE });
  res.json(next);
});

// DELETE /api/recurring/rules/:id → 204; clears seriesId/logicalMonth from meta
recurringRouter.delete("/rules/:id", (req: Request, res: Response) => {
  const id = String(req.params.id);
  if (!deleteRecurringRule(id)) return void res.status(404).json({ error: RULE_GONE });
  res.status(204).end();
});

// POST /api/recurring/rules/:id/rematch → { updated: number }
recurringRouter.post("/rules/:id/rematch", (req: Request, res: Response) => {
  const id = String(req.params.id);
  const rules = loadRules();
  // No client caller (see `ledgerApi.recurring`) — dev/API-only, stays English.
  if (!rules.some((r) => r.id === id))
    return void res.status(404).json({ error: "rule not found" });
  const updated = rematchAllMonths(rules, loadCatRules(), id);
  res.json({ updated });
});

/**
 * Seeds a rule from the recurring detector's output for `key` and stores it.
 * `"notDetected"` when the detector no longer finds that key.
 */
export function createRuleFromDetection(
  key: string,
  direction: "expense" | "income",
): RecurringRule | "notDetected" {
  const months = listTxMonths();
  const all: TxRow[] = months.flatMap((m) => {
    const txs = readTxMonth(m) as Transaction[];
    const metas = readMetaMap(m);
    return txs.map((t) => {
      const meta = metas.get(t.txId);
      return {
        ...t,
        cat: meta?.catOverride ?? "other",
      } as TxRow;
    });
  });
  const items = detectRecurring(all, [], undefined, direction);
  const item = items.find((it) => it.key === key);
  if (!item) return "notDetected";

  const sample = item.transactions[0];
  const isExpense = item.avgCents < 0;
  const cdtrIban = sample?._cdtrIban;
  const dbtrIban = sample?._dbtrIban;
  const counterpartyIban = isExpense ? cdtrIban : dbtrIban;
  const counterpartyName = isExpense
    ? sample?._ultCdtr || sample?._cdtrNm
    : sample?._dbtrNm || sample?._cdtrNm;
  const dayOfMonth = sample?.date ? +sample.date.slice(8, 10) : 1;
  // Rent paid in parts (ORGME-RENT-PARTS): one rule for the sum of a period.
  // Its date window must reach the earliest part from the latest one.
  const paidInParts = hasSeveralBookingsPerPeriod(item);
  const startMonth: MonthKey = months[0] ?? sample.date.slice(0, 7);

  const schedule: RecurringSchedule =
    item.freq === "weekly"
      ? {
          kind: "weekly",
          weekday: weekdayOfKey(sample.date),
        }
      : item.freq === "quarterly"
        ? {
            kind: "quarterly",
            monthOffset: ((+sample.date.slice(5, 7) - 1) % 3) as 0 | 1 | 2,
            dayOfMonth,
          }
        : item.freq === "yearly"
          ? { kind: "yearly", month: +sample.date.slice(5, 7), dayOfMonth }
          : { kind: "monthly", dayOfMonth };

  const rule: RecurringRule = {
    id: makeRuleId(),
    label: item.desc,
    direction: isExpense ? "expense" : "income",
    defaultCat: sample?.cat ?? "other",
    match: {
      counterpartyIban: counterpartyIban || undefined,
      counterpartyName: counterpartyName?.toLowerCase() || undefined,
      descKey: key,
      expectedAmountCents: paidInParts ? item.periodCents : item.avgCents,
      amountTolerancePct: 5,
      dateTolerance: paidInParts ? Math.min(31, 5 + daySpreadWithinPeriod(item)) : 5,
      ...(paidInParts ? { amountIsPeriodSum: true } : {}),
    },
    schedule,
    active: true,
    startMonth,
    logicalMonthPolicy: "scheduledMonth",
    // A month with two rent parts holds two real bookings, not a duplicate
    // (ORGME-ABO-INTERVAL).
    deduplicateStats: !paidInParts,
    projectFuture: false,
  };
  const catRules = loadCatRules();
  const rules = loadRules();
  rules.push(rule);
  saveRules(rules);
  rematchAllMonths(rules, catRules, rule.id);
  return rule;
}

// POST /api/recurring/rules/from-detection
//   body: { key: string, direction?: "expense" | "income" }  (default expense)
recurringRouter.post("/rules/from-detection", (req: Request, res: Response) => {
  const { key, direction = "expense" } = req.body as {
    key?: string;
    direction?: unknown;
  };
  if (!key) return void res.status(400).json({ error: "key fehlt — bitte ein Abo auswählen" });
  if (direction !== "expense" && direction !== "income")
    return void res.status(400).json({
      error: "Richtung muss „expense“ oder „income“ sein",
    });

  const rule = createRuleFromDetection(key, direction);
  if (rule === "notDetected")
    return void res.status(404).json({
      error:
        "Nicht mehr als wiederkehrend erkannt — bitte die Liste aktualisieren und erneut versuchen",
    });
  res.json(rule);
});
