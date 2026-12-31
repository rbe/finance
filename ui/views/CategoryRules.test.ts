// id: ADR-0003
import { describe, expect, it } from "vitest";
import type { Category } from "../../shared/kernel/types.ts";
import type { CatRule } from "../../shared/ledger/categorize.ts";
import {
  addKeyword,
  moveKeyword,
  orderByRules,
  removeKeyword,
  withKeyword,
} from "./CategoryRules.ts";

// `sub` has two rules: the first wins over `food`, the second does not.
const RULES: CatRule[] = [
  { cat: "sub", kw: ["stream"] },
  { cat: "food", kw: ["markt"] },
  { cat: "sub", kw: ["musik", "zeitung"] },
];
const cat = (id: string): Category => ({
  id,
  label: id,
  icon: "Package",
  budgetCents: 0,
  color: "#888888",
});
const ids = (cats: Category[]) => cats.map(({ id }) => id);

describe("a category with two rules", () => {
  it("adds and removes a keyword only in its first rule", () => {
    expect(addKeyword(RULES, "sub", "film")).toEqual([
      { cat: "sub", kw: ["stream", "film"] },
      RULES[1],
      RULES[2],
    ]);
    expect(removeKeyword(RULES, "sub", 0)).toEqual([{ cat: "sub", kw: [] }, RULES[1], RULES[2]]);
  });

  it("gives the keyword away and keeps those of the second rule", () => {
    expect(moveKeyword(RULES, { catId: "sub", index: 0 }, "food")).toEqual([
      { cat: "sub", kw: [] },
      { cat: "food", kw: ["markt", "stream"] },
      RULES[2],
    ]);
  });

  it("adds no keyword that one of its rules has already", () => {
    expect(withKeyword(RULES, "sub", "musik")).toEqual(RULES);
    expect(withKeyword(RULES, "sub", "film")[2]).toEqual(RULES[2]);
    expect(withKeyword(RULES, "car", "tanken")).toEqual([...RULES, { cat: "car", kw: ["tanken"] }]);
  });

  it("stands once in the list of categories, also when it was there twice", () => {
    const cats = ["car", "sub", "food", "sub"].map(cat);
    expect(ids(orderByRules(cats, RULES))).toEqual(["sub", "food", "car"]);
  });
});
