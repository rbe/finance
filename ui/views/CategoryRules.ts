// The changes of the keyword rules. Their order is the priority of the categories.
import type { Category } from "../../shared/kernel/types.ts";
import type { CatRule } from "../../shared/ledger/categorize.ts";

/**
 * Moves one rule. Returns `null`, never a scrambled list, when an index is
 * outside of the list: `splice` reads a negative index from the end, and a
 * saved list sorts every booking again.
 */
export function moveRule(rules: CatRule[], from: number, to: number): CatRule[] | null {
  const inside = (index: number) => index >= 0 && index < rules.length;
  if (!inside(from) || !inside(to)) return null;
  const next = [...rules];
  const [rule] = next.splice(from, 1);
  next.splice(to, 0, rule);
  return next;
}

/**
 * Changes the first rule of the category, which is the one the pages show. A
 * category can have more rules, with keywords of another priority: they stay.
 */
function changeKeywords(
  rules: CatRule[],
  catId: string,
  change: (kw: string[]) => string[],
): CatRule[] {
  const first = rules.findIndex((rule) => rule.cat === catId);
  return rules.map((rule, i) => (i === first ? { ...rule, kw: change(rule.kw) } : rule));
}

export function addKeyword(rules: CatRule[], catId: string, keyword: string): CatRule[] {
  return changeKeywords(rules, catId, (kw) => [...kw, keyword]);
}

/** Adds a keyword that no rule of the category has yet, and the rule if there is none. */
export function withKeyword(rules: CatRule[], catId: string, keyword: string): CatRule[] {
  const own = rules.filter((rule) => rule.cat === catId);
  if (own.length === 0) return [...rules, { cat: catId, kw: [keyword] }];
  if (own.some((rule) => rule.kw.includes(keyword))) return rules;
  return addKeyword(rules, catId, keyword);
}

export function removeKeyword(rules: CatRule[], catId: string, index: number): CatRule[] {
  return changeKeywords(rules, catId, (kw) => kw.filter((_, i) => i !== index));
}

/** One keyword, named by its category and its place. */
export interface KeywordPlace {
  catId: string;
  index: number;
}

/** Gives a keyword to another category. `null` when there is nothing to move. */
export function moveKeyword(rules: CatRule[], from: KeywordPlace, to: string): CatRule[] | null {
  const keyword = rules.find((rule) => rule.cat === from.catId)?.kw[from.index];
  if (keyword === undefined || from.catId === to) return null;
  if (!rules.some((rule) => rule.cat === to)) return null;
  return addKeyword(removeKeyword(rules, from.catId, from.index), to, keyword);
}

/** Each category once, in the order of the first rules, then those without a rule. */
export function orderByRules(cats: Category[], rules: CatRule[]): Category[] {
  const byId = new Map(cats.map((cat) => [cat.id, cat]));
  const ids = new Set([...rules.map((rule) => rule.cat), ...byId.keys()]);
  return [...ids].flatMap((id) => byId.get(id) ?? []);
}

/** A rule without keywords for each category that has none yet. */
export function missingRules(cats: Category[], rules: CatRule[]): CatRule[] {
  return cats
    .filter((cat) => !rules.some((rule) => rule.cat === cat.id))
    .map((cat) => ({ cat: cat.id, kw: [] }));
}
