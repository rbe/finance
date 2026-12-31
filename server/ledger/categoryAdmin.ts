import { kvGet, kvSet } from "../core/kv.ts";
import { FALLBACK_CAT_ID } from "../../shared/ledger/categorize.ts";
import type { CatRule } from "../../shared/ledger/categorize.ts";
import type { Category } from "../../shared/kernel/types.ts";
import { readMetaMonth } from "./meta.ts";
import { loadRules } from "./recurringRoutes.ts";
import { loadCats } from "./statsQueries.ts";
import { listTxMonths } from "./tx.ts";

/**
 * Category and keyword-rule changes of the assistant (ADR-0007): the same
 * documents the settings view writes, `fdv2_cats` and `fdv2_cat_rules`. Every
 * function answers with its result or `{ error }`; none throws for a request
 * it refuses.
 */

export type Refused = { error: string };

export const DEFAULT_CATEGORY_ICON = "Package";
export const DEFAULT_CATEGORY_COLOR = "#60a5fa";

export function loadCatRules(): CatRule[] {
  const raw = kvGet("fdv2_cat_rules");
  if (!raw) return [];
  try {
    return JSON.parse(raw) as CatRule[];
  } catch {
    return [];
  }
}

function saveCats(cats: Category[]): void {
  kvSet("fdv2_cats", JSON.stringify(cats));
}

function saveCatRules(rules: CatRule[]): void {
  kvSet("fdv2_cat_rules", JSON.stringify(rules));
}

/** A category id, or the id of the category with this label (any case). */
export function categoryIdOf(cats: Category[], idOrLabel: string): string | null {
  const wanted = idOrLabel.trim().toLowerCase();
  const hit = cats.find((c) => c.id.toLowerCase() === wanted || c.label.toLowerCase() === wanted);
  return hit?.id ?? null;
}

/** A new category id, formed like the settings view forms it (`cat_<ms>`), never a duplicate. */
function newCategoryId(cats: Category[]): string {
  let stamp = Date.now();
  while (cats.some((c) => c.id === `cat_${stamp}`)) stamp++;
  return `cat_${stamp}`;
}

/** What a category looks like to the model: label and settings, no id of a booking. */
export function categoryForAI(c: Category) {
  return {
    id: c.id,
    label: c.label,
    budgetCents: c.budgetCents,
    color: c.color,
    icon: c.icon,
    neutral: c.neutral === true,
  };
}

export interface CategoryFields {
  label?: string;
  budgetCents?: number;
  color?: string;
  icon?: string;
  neutral?: boolean;
}

function isLabelTaken(cats: Category[], label: string, exceptId?: string) {
  const wanted = label.trim().toLowerCase();
  return cats.some((c) => c.id !== exceptId && c.label.trim().toLowerCase() === wanted);
}

/** Adds a category and, like the settings view, an empty keyword row for it. */
export function createCategory(
  fields: CategoryFields & { label: string },
): { category: ReturnType<typeof categoryForAI> } | Refused {
  const cats = loadCats();
  const label = fields.label.trim();
  if (!label) return { error: "The label is empty." };
  if (isLabelTaken(cats, label)) return { error: `A category "${label}" exists already.` };
  const neutral = fields.neutral === true;
  const category: Category = {
    id: newCategoryId(cats),
    label,
    icon: fields.icon ?? DEFAULT_CATEGORY_ICON,
    budgetCents: neutral ? 0 : (fields.budgetCents ?? 0),
    color: fields.color ?? DEFAULT_CATEGORY_COLOR,
    ...(neutral ? { neutral: true } : {}),
  };
  saveCats([...cats, category]);
  const rules = loadCatRules();
  if (!rules.some((r) => r.cat === category.id))
    saveCatRules([...rules, { cat: category.id, kw: [] }]);
  return { category: categoryForAI(category) };
}

/** Changes the given fields of one category. A neutral category has no budget (ADR-0019). */
export function updateCategory(
  idOrLabel: string,
  fields: CategoryFields,
): { category: ReturnType<typeof categoryForAI> } | Refused {
  const cats = loadCats();
  const id = categoryIdOf(cats, idOrLabel);
  if (!id) return { error: `Unknown category "${idOrLabel}".` };
  const current = cats.find((c) => c.id === id)!;
  const label = fields.label === undefined ? current.label : fields.label.trim();
  if (!label) return { error: "The label is empty." };
  if (isLabelTaken(cats, label, id)) return { error: `A category "${label}" exists already.` };
  const neutral = fields.neutral ?? current.neutral === true;
  const { neutral: _drop, ...rest } = current;
  void _drop;
  const next: Category = {
    ...rest,
    label,
    icon: fields.icon ?? current.icon,
    color: fields.color ?? current.color,
    budgetCents: neutral ? 0 : (fields.budgetCents ?? current.budgetCents),
    ...(neutral ? { neutral: true } : {}),
  };
  saveCats(cats.map((c) => (c.id === id ? next : c)));
  return { category: categoryForAI(next) };
}

/** How many places still use a category: bookings, keywords, recurring rules. */
export function categoryUsage(id: string) {
  let bookings = 0;
  for (const month of listTxMonths())
    for (const m of readMetaMonth(month)) if (m.catOverride === id) bookings++;
  const keywords = loadCatRules()
    .filter((r) => r.cat === id)
    .reduce((n, r) => n + r.kw.length, 0);
  const recurringRules = loadRules().filter((r) => r.defaultCat === id).length;
  return { bookings, keywords, recurringRules };
}

/** Deletes a category that nothing uses; its empty keyword row goes with it. */
export function deleteCategory(
  idOrLabel: string,
): { deleted: ReturnType<typeof categoryForAI> } | Refused {
  const cats = loadCats();
  const id = categoryIdOf(cats, idOrLabel);
  if (!id) return { error: `Unknown category "${idOrLabel}".` };
  if (id === FALLBACK_CAT_ID) return { error: "The fallback category cannot be deleted." };
  const use = categoryUsage(id);
  if (use.bookings + use.keywords + use.recurringRules > 0)
    return {
      error: `Category "${idOrLabel}" is still used by ${use.bookings} bookings, ${use.keywords} keywords and ${use.recurringRules} recurring rules. Move or delete those first.`,
    };
  const gone = cats.find((c) => c.id === id)!;
  saveCats(cats.filter((c) => c.id !== id));
  const rules = loadCatRules();
  if (rules.some((r) => r.cat === id)) saveCatRules(rules.filter((r) => r.cat !== id));
  return { deleted: categoryForAI(gone) };
}

// ── Keyword rules: one row per category, `kw` is its keyword list ────────────

const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

function ruleOf(category: string): { id: string; rules: CatRule[]; index: number } | Refused {
  const id = categoryIdOf(loadCats(), category);
  if (!id) return { error: `Unknown category "${category}".` };
  const rules = loadCatRules();
  return { id, rules, index: rules.findIndex((r) => r.cat === id) };
}

/** Adds one keyword to a category's keyword rule; the row is created when missing. */
export function addKeyword(
  category: string,
  keyword: string,
): { category: string; keywords: string[] } | Refused {
  const kw = keyword.trim();
  if (!kw) return { error: "The keyword is empty." };
  const hit = ruleOf(category);
  if ("error" in hit) return hit;
  const { id, rules, index } = hit;
  if (index >= 0 && rules[index].kw.some((k) => same(k, kw)))
    return { error: `"${kw}" is a keyword of this category already.` };
  const next =
    index >= 0
      ? rules.map((r, i) => (i === index ? { ...r, kw: [...r.kw, kw] } : r))
      : [...rules, { cat: id, kw: [kw] }];
  saveCatRules(next);
  return { category: id, keywords: next.find((r) => r.cat === id)!.kw };
}

/** Replaces one keyword of a category with another. */
export function updateKeyword(
  category: string,
  keyword: string,
  newKeyword: string,
): { category: string; keywords: string[] } | Refused {
  const kw = newKeyword.trim();
  if (!kw) return { error: "The new keyword is empty." };
  const hit = ruleOf(category);
  if ("error" in hit) return hit;
  const { id, rules, index } = hit;
  const at = index < 0 ? -1 : rules[index].kw.findIndex((k) => same(k, keyword));
  if (at < 0) return { error: `"${keyword}" is no keyword of this category.` };
  if (rules[index].kw.some((k, i) => i !== at && same(k, kw)))
    return { error: `"${kw}" is a keyword of this category already.` };
  const keywords = rules[index].kw.map((k, i) => (i === at ? kw : k));
  saveCatRules(rules.map((r, i) => (i === index ? { ...r, kw: keywords } : r)));
  return { category: id, keywords };
}

/** Removes one keyword from a category. The row stays, possibly empty, as in the settings view. */
export function deleteKeyword(
  category: string,
  keyword: string,
): { category: string; keywords: string[] } | Refused {
  const hit = ruleOf(category);
  if ("error" in hit) return hit;
  const { id, rules, index } = hit;
  const at = index < 0 ? -1 : rules[index].kw.findIndex((k) => same(k, keyword));
  if (at < 0) return { error: `"${keyword}" is no keyword of this category.` };
  const keywords = rules[index].kw.filter((_, i) => i !== at);
  saveCatRules(rules.map((r, i) => (i === index ? { ...r, kw: keywords } : r)));
  return { category: id, keywords };
}
