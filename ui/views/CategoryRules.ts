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

function changeKeywords(
  rules: CatRule[],
  catId: string,
  change: (kw: string[]) => string[],
): CatRule[] {
  return rules.map((rule) => (rule.cat === catId ? { ...rule, kw: change(rule.kw) } : rule));
}

export function addKeyword(rules: CatRule[], catId: string, keyword: string): CatRule[] {
  return changeKeywords(rules, catId, (kw) => [...kw, keyword]);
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

/** The categories in the order of their rules, then those without a rule. */
export function orderByRules(cats: Category[], rules: CatRule[]): Category[] {
  const ordered = rules.flatMap((rule) => cats.filter((cat) => cat.id === rule.cat));
  return [...ordered, ...cats.filter((cat) => !rules.some((rule) => rule.cat === cat.id))];
}

/** A rule without keywords for each category that has none yet. */
export function missingRules(cats: Category[], rules: CatRule[]): CatRule[] {
  return cats
    .filter((cat) => !rules.some((rule) => rule.cat === cat.id))
    .map((cat) => ({ cat: cat.id, kw: [] }));
}
