import { z } from "zod";
import { financeTool } from "../assistant/financeTool.ts";
import { fmtCents } from "../../shared/kernel/format.ts";
import { isDateKey, isMonthKey } from "../../shared/kernel/dateKey.ts";
import { fmtPriceE4 } from "../../shared/ledger/depot.ts";
import type { MonthKey, RecurringRule } from "../../shared/kernel/types.ts";
import { BOOKING_REF_RE, findBookingByRef } from "./bookingRef.ts";
import {
  addKeyword,
  categoryIdOf,
  createCategory,
  deleteCategory,
  deleteKeyword,
  updateCategory,
  updateKeyword,
} from "./categoryAdmin.ts";
import { enterDepotPrice, removeDepotPrice } from "./depotRoutes.ts";
import { patchMetaForTx, readMetaMap, withManualCatSource } from "./meta.ts";
import { recategorizeAll } from "./recategorizeRoutes.ts";
import {
  createRuleFromDetection,
  deleteRecurringRule,
  loadRules,
  recategorizeAbo,
  setAboIgnored,
  setAboReminder,
  updateRecurringRule,
} from "./recurringRoutes.ts";
import { loadCats } from "./statsQueries.ts";

/**
 * The assistant's finance write tools (ADR-0007 decision 8, W-23). The owner's
 * rule: the assistant manages the finance data except the bookings
 * themselves. These tools therefore write only the `TxMeta` sidecar
 * (`meta_*`), the KV documents (`fdv2_cats`, `fdv2_cat_rules`,
 * `fdv2_abo_ignored`, `fdv2_abo_reminders`, `fdv2_recurring_rules`) and the
 * entered depot prices. None creates, changes or deletes a `Transaction`, and
 * none writes a `tx_*` file. Each calls the function its route calls. A
 * request a tool refuses comes back as `{ error }`, never as a throw.
 */

// ── Argument schemas ─────────────────────────────────────────────────────────

const monthArg = z
  .string()
  .max(7)
  .refine(isMonthKey, "Month as YYYY-MM")
  .describe("Month (YYYY-MM) of the booking's date, as list_transactions shows it");

const refArg = z
  .string()
  .regex(BOOKING_REF_RE, "12 hex characters")
  .describe("The booking's ref from list_transactions");

const categoryArg = z.string().min(1).max(100).describe("Category id or name");

const aboArg = z.string().min(1).max(200).describe("The Abo's key, as list_recurring shows it");

const dateArg = z.string().refine(isDateKey, "Date as YYYY-MM-DD").describe("Date as YYYY-MM-DD");

const colorArg = z.string().regex(/^#[0-9a-fA-F]{6}$/, "Colour as #rrggbb");

const iconArg = z.string().regex(/^[A-Za-z0-9]{1,40}$/, "Icon name, e.g. Home or ShoppingCart");

/** A euro amount with at most `decimals` decimals, as integer cents or E4 units. */
function wholeUnits(value: number, perEuro: number): number | null {
  const scaled = value * perEuro;
  const rounded = Math.round(scaled);
  return Math.abs(scaled - rounded) < 1e-6 ? rounded : null;
}

const budgetArg = z
  .number()
  .min(0)
  .max(1_000_000)
  .refine((n) => wholeUnits(n, 100) !== null, "At most 2 decimals")
  .describe("Monthly budget in euro, at most 2 decimals");

const signedEuroArg = z
  .number()
  .min(-1_000_000)
  .max(1_000_000)
  .refine((n) => wholeUnits(n, 100) !== null, "At most 2 decimals")
  .describe("Euro amount, at most 2 decimals; negative for an expense");

// ── Booking sidecar tools ────────────────────────────────────────────────────

type Patch = Parameters<typeof patchMetaForTx>[2];

/** Resolves the booking and applies `patch` to its sidecar entry only. */
function patchBooking(month: MonthKey, ref: string, patch: Patch) {
  const found = findBookingByRef(month, ref);
  if (!found.ok) return { error: found.error };
  patchMetaForTx(found.month, found.txId, withManualCatSource(patch));
  return null;
}

export function setBookingCategory(args: { month: MonthKey; ref: string; category: string }) {
  const id = categoryIdOf(loadCats(), args.category);
  if (!id) return { error: `Unknown category "${args.category}".` };
  const refused = patchBooking(args.month, args.ref, {
    catOverride: id,
    catSource: "manual",
  });
  return refused ?? { ref: args.ref, category: id };
}

export function setBookingNote(args: { month: MonthKey; ref: string; note: string }) {
  const note = args.note.trim();
  const refused = patchBooking(args.month, args.ref, {
    notes: note === "" ? undefined : note,
  });
  return refused ?? { ref: args.ref, note };
}

export function setBookingHidden(args: { month: MonthKey; ref: string; hidden: boolean }) {
  const found = findBookingByRef(args.month, args.ref);
  if (!found.ok) return { error: found.error };
  const meta = readMetaMap(found.month).get(found.txId);
  if (meta?.hiddenReason === "deduplicated")
    return {
      error: "This booking is hidden by a recurring rule (deduplicated). Change the rule instead.",
    };
  patchMetaForTx(
    found.month,
    found.txId,
    args.hidden
      ? { hiddenFromStats: true, hiddenReason: "manual" }
      : { hiddenFromStats: undefined, hiddenReason: undefined },
  );
  return { ref: args.ref, hiddenFromTotals: args.hidden };
}

/** The Haushaltsbuch write tools: booking category, note, hide; categories; keyword rules; Abos; recurring rules. */
export function createHaushaltsbuchWriteTools() {
  const bookingCategory = financeTool((args) => setBookingCategory(args), {
    name: "set_booking_category",
    kind: "write",
    description:
      "Sets the category of one booking (marked as chosen by the owner, so keyword runs keep it). The booking itself is not changed.",
    schema: z.object({ month: monthArg, ref: refArg, category: categoryArg }),
  });

  const bookingNote = financeTool((args) => setBookingNote(args), {
    name: "set_booking_note",
    kind: "write",
    description:
      "Sets or clears the owner's note on one booking. An empty note clears it. The booking itself is not changed.",
    schema: z.object({
      month: monthArg,
      ref: refArg,
      note: z.string().max(500).describe("Note text; empty string clears"),
    }),
  });

  const bookingHidden = financeTool((args) => setBookingHidden(args), {
    name: "set_booking_hidden",
    kind: "write",
    description:
      "Hides one booking from the totals (hidden: true) or shows it again (hidden: false). The booking itself is not changed.",
    schema: z.object({ month: monthArg, ref: refArg, hidden: z.boolean() }),
  });

  const categoryCreate = financeTool(
    ({ label, budget, color, icon, neutral }) =>
      createCategory({
        label,
        budgetCents: budget === undefined ? undefined : (wholeUnits(budget, 100) ?? 0),
        color,
        icon,
        neutral,
      }),
    {
      name: "create_category",
      kind: "write",
      description:
        "Creates a category with an optional monthly budget (euro), colour (#rrggbb), icon name and neutral flag (money between own accounts, counted in no total). Refuses a label that exists.",
      schema: z.object({
        label: z.string().min(1).max(60),
        budget: budgetArg.optional(),
        color: colorArg.optional(),
        icon: iconArg.optional(),
        neutral: z.boolean().optional(),
      }),
    },
  );

  const categoryUpdate = financeTool(
    ({ category, label, budget, color, icon, neutral }) =>
      updateCategory(category, {
        label,
        budgetCents: budget === undefined ? undefined : (wholeUnits(budget, 100) ?? 0),
        color,
        icon,
        neutral,
      }),
    {
      name: "update_category",
      kind: "write",
      description:
        "Changes the name, monthly budget (euro), colour, icon or neutral flag of one category. Only the given fields change. A neutral category has no budget.",
      schema: z.object({
        category: categoryArg,
        label: z.string().min(1).max(60).optional(),
        budget: budgetArg.optional(),
        color: colorArg.optional(),
        icon: iconArg.optional(),
        neutral: z.boolean().optional(),
      }),
    },
  );

  const categoryDelete = financeTool(({ category }) => deleteCategory(category), {
    name: "delete_category",
    kind: "delete",
    description:
      "Deletes a category. Refuses while any booking, keyword or recurring rule still uses it and says how many do.",
    schema: z.object({ category: categoryArg }),
  });

  const keywordArg = z.string().min(1).max(100);

  const keywordAdd = financeTool(({ category, keyword }) => addKeyword(category, keyword), {
    name: "add_keyword_rule",
    kind: "write",
    description:
      "Adds a keyword to a category. A booking whose text contains the keyword gets that category on the next recategorize_bookings run. Does not recategorize.",
    schema: z.object({ category: categoryArg, keyword: keywordArg }),
  });

  const keywordUpdate = financeTool(
    ({ category, keyword, newKeyword }) => updateKeyword(category, keyword, newKeyword),
    {
      name: "update_keyword_rule",
      kind: "write",
      description: "Replaces one keyword of a category with another. Does not recategorize.",
      schema: z.object({
        category: categoryArg,
        keyword: keywordArg,
        newKeyword: keywordArg,
      }),
    },
  );

  const keywordDelete = financeTool(({ category, keyword }) => deleteKeyword(category, keyword), {
    name: "delete_keyword_rule",
    kind: "delete",
    description: "Removes one keyword from a category. Does not recategorize.",
    schema: z.object({ category: categoryArg, keyword: keywordArg }),
  });

  const recategorize = financeTool(() => recategorizeAll(), {
    name: "recategorize_bookings",
    kind: "write",
    description:
      "Applies the keyword rules to every booking whose category was set by rules or is missing. Categories chosen by the owner or by recurring rules are kept. Returns updated, kept and months.",
    schema: z.object({}),
  });

  const aboIgnored = financeTool(
    ({ abo, ignored }) => {
      setAboIgnored(abo, ignored);
      return { abo, ignored };
    },
    {
      name: "set_abo_ignored",
      kind: "write",
      description:
        "Ignores a recurring payment (Abo) so it no longer shows in the Abo list and totals (ignored: true), or shows it again (false).",
      schema: z.object({ abo: aboArg, ignored: z.boolean() }),
    },
  );

  const aboReminder = financeTool(
    ({ abo, date }) => {
      setAboReminder(abo, date);
      return { abo, reminderDate: date };
    },
    {
      name: "set_abo_reminder",
      kind: "write",
      description: "Sets the cancellation-reminder date of an Abo, or clears it with null.",
      schema: z.object({ abo: aboArg, date: dateArg.nullable() }),
    },
  );

  const aboCategory = financeTool(
    ({ abo, category }) => {
      const id = categoryIdOf(loadCats(), category);
      if (!id) return { error: `Unknown category "${category}".` };
      return { abo, category: id, updated: recategorizeAbo(abo, id) };
    },
    {
      name: "set_abo_category",
      kind: "write",
      description:
        "Sets the category of every booking of one Abo (marked as chosen by the owner). Returns how many bookings changed.",
      schema: z.object({ abo: aboArg, category: categoryArg }),
    },
  );

  const ruleCreate = financeTool(
    ({ abo, direction }) => {
      const rule = createRuleFromDetection(abo, direction ?? "expense");
      return rule === "notDetected"
        ? { error: "This Abo is not detected as recurring any more." }
        : { rule: recurringRuleForAI(rule) };
    },
    {
      name: "create_recurring_rule_from_abo",
      kind: "write",
      description:
        "Creates a recurring rule from a detected Abo (its key from list_recurring) and binds the matching bookings to it.",
      schema: z.object({
        abo: aboArg,
        direction: z.enum(["expense", "income"]).optional(),
      }),
    },
  );

  const scheduleArg = z.discriminatedUnion("kind", [
    z.object({
      kind: z.literal("weekly"),
      weekday: z.number().int().min(0).max(6),
    }),
    z.object({
      kind: z.literal("monthly"),
      dayOfMonth: z.number().int().min(1).max(31),
    }),
    z.object({
      kind: z.literal("quarterly"),
      monthOffset: z.union([z.literal(0), z.literal(1), z.literal(2)]),
      dayOfMonth: z.number().int().min(1).max(31),
    }),
    z.object({
      kind: z.literal("yearly"),
      month: z.number().int().min(1).max(12),
      dayOfMonth: z.number().int().min(1).max(31),
    }),
  ]);

  const ruleUpdate = financeTool(
    (args) => {
      const patch = recurringPatchFrom(args);
      if ("error" in patch) return patch;
      const next = updateRecurringRule(args.id, patch.value);
      return next ? { rule: recurringRuleForAI(next) } : { error: `No recurring rule ${args.id}.` };
    },
    {
      name: "update_recurring_rule",
      kind: "write",
      description:
        "Changes fields of a recurring rule (id from list_recurring_rules) and binds the bookings again. Only the given fields change. endMonth null removes the end.",
      schema: z.object({
        id: z.string().min(1).max(100),
        label: z.string().min(1).max(100).optional(),
        category: categoryArg.optional(),
        active: z.boolean().optional(),
        startMonth: monthArg.optional(),
        endMonth: monthArg.nullable().optional(),
        expectedAmount: signedEuroArg.optional(),
        amountTolerancePct: z.number().min(0).max(100).optional(),
        dateTolerance: z.number().int().min(0).max(31).optional(),
        amountIsPeriodSum: z.boolean().optional(),
        logicalMonthPolicy: z.enum(["calendar", "scheduledMonth", "nearestMonth"]).optional(),
        deduplicateStats: z.boolean().optional(),
        projectFuture: z.boolean().optional(),
        schedule: scheduleArg.optional(),
      }),
    },
  );

  const ruleDelete = financeTool(
    ({ id }) => (deleteRecurringRule(id) ? { deleted: id } : { error: `No recurring rule ${id}.` }),
    {
      name: "delete_recurring_rule",
      kind: "delete",
      description:
        "Deletes a recurring rule (id from list_recurring_rules) and clears its binding from the bookings. The bookings stay.",
      schema: z.object({ id: z.string().min(1).max(100) }),
    },
  );

  return [
    bookingCategory,
    bookingNote,
    bookingHidden,
    categoryCreate,
    categoryUpdate,
    categoryDelete,
    keywordAdd,
    keywordUpdate,
    keywordDelete,
    recategorize,
    aboIgnored,
    aboReminder,
    aboCategory,
    ruleCreate,
    ruleUpdate,
    ruleDelete,
  ];
}

// ── Recurring rules: read projection and patch ───────────────────────────────

/** A recurring rule as the model may see it: no IBAN of the counterparty. */
export function recurringRuleForAI(r: RecurringRule) {
  const label = loadCats().find((c) => c.id === r.defaultCat)?.label;
  return {
    id: r.id,
    label: r.label,
    direction: r.direction,
    category: label ?? r.defaultCat,
    expectedAmount: fmtCents(r.match.expectedAmountCents, true),
    amountTolerancePct: r.match.amountTolerancePct,
    dateTolerance: r.match.dateTolerance,
    amountIsPeriodSum: r.match.amountIsPeriodSum === true,
    matchesText: r.match.descKey ?? null,
    schedule: r.schedule,
    active: r.active,
    startMonth: r.startMonth,
    endMonth: r.endMonth ?? null,
    logicalMonthPolicy: r.logicalMonthPolicy,
    deduplicateStats: r.deduplicateStats,
    projectFuture: r.projectFuture,
  };
}

interface RecurringPatchArgs {
  label?: string;
  category?: string;
  active?: boolean;
  startMonth?: string;
  endMonth?: string | null;
  expectedAmount?: number;
  amountTolerancePct?: number;
  dateTolerance?: number;
  amountIsPeriodSum?: boolean;
  logicalMonthPolicy?: RecurringRule["logicalMonthPolicy"];
  deduplicateStats?: boolean;
  projectFuture?: boolean;
  schedule?: RecurringRule["schedule"];
}

/** The `PATCH /api/recurring/rules/:id` body for the given tool arguments. */
function recurringPatchFrom(
  a: RecurringPatchArgs,
): { value: Partial<RecurringRule> } | { error: string } {
  const patch: Partial<RecurringRule> = {};
  if (a.category !== undefined) {
    const id = categoryIdOf(loadCats(), a.category);
    if (!id) return { error: `Unknown category "${a.category}".` };
    patch.defaultCat = id;
  }
  if (a.label !== undefined) patch.label = a.label.trim();
  if (a.active !== undefined) patch.active = a.active;
  if (a.startMonth !== undefined) patch.startMonth = a.startMonth as MonthKey;
  if (a.endMonth !== undefined)
    patch.endMonth = a.endMonth === null ? undefined : (a.endMonth as MonthKey);
  if (a.logicalMonthPolicy !== undefined) patch.logicalMonthPolicy = a.logicalMonthPolicy;
  if (a.deduplicateStats !== undefined) patch.deduplicateStats = a.deduplicateStats;
  if (a.projectFuture !== undefined) patch.projectFuture = a.projectFuture;
  if (a.schedule !== undefined) patch.schedule = a.schedule;
  const match: Partial<RecurringRule["match"]> = {};
  if (a.expectedAmount !== undefined)
    match.expectedAmountCents = wholeUnits(a.expectedAmount, 100) ?? 0;
  if (a.amountTolerancePct !== undefined) match.amountTolerancePct = a.amountTolerancePct;
  if (a.dateTolerance !== undefined) match.dateTolerance = a.dateTolerance;
  if (a.amountIsPeriodSum !== undefined) match.amountIsPeriodSum = a.amountIsPeriodSum;
  if (Object.keys(match).length > 0) patch.match = match as RecurringRule["match"];
  if (Object.keys(patch).length === 0) return { error: "No field to change was given." };
  return { value: patch };
}

/** `list_recurring_rules`: the recurring rules with their ids. */
export function createRecurringRuleReadTools() {
  return [
    financeTool(() => ({ rules: loadRules().map((r) => recurringRuleForAI(r)) }), {
      name: "list_recurring_rules",
      kind: "read",
      description:
        "The recurring rules (Dauerauftrag and regular income) with their id, category, expected amount, schedule and settings.",
      schema: z.object({}),
    }),
  ];
}

// ── Depot price tools ────────────────────────────────────────────────────────

const isinArg = z.string().regex(/^[A-Z]{2}[A-Z0-9]{9}[0-9]$/, "ISIN, e.g. DE0007164600");

/** The depot write tools: the owner's entered prices only. Bestand and watchlist uploads stay in the view. */
export function createDepotWriteTools() {
  const setPrice = financeTool(
    ({ isin, price, date }) => {
      const priceE4 = wholeUnits(price, 10_000);
      const outcome = enterDepotPrice(isin, priceE4, date);
      return outcome.ok
        ? {
            isin,
            price: fmtPriceE4(outcome.answer.priceE4),
            date: outcome.answer.date,
          }
        : { error: outcome.error };
    },
    {
      name: "set_depot_price",
      kind: "write",
      description:
        "Enters the owner's price for a held or watched security on a date. It replaces an earlier entered price. Refuses a price of 0, a future date and a date before the bank's price date.",
      schema: z.object({
        isin: isinArg,
        price: z
          .number()
          .positive()
          .max(10_000_000)
          .refine((n) => wholeUnits(n, 10_000) !== null, "At most 4 decimals")
          .describe("Price per share in EUR, at most 4 decimals"),
        date: dateArg,
      }),
    },
  );

  const deletePrice = financeTool(
    ({ isin }) => {
      const outcome = removeDepotPrice(isin);
      return outcome.ok ? { deleted: isin } : { error: outcome.error };
    },
    {
      name: "delete_depot_price",
      kind: "delete",
      description:
        "Removes the owner's entered price of a security; it is valued at the bank's price again.",
      schema: z.object({ isin: isinArg }),
    },
  );

  return [setPrice, deletePrice];
}
