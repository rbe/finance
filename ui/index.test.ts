// id: ADR-2026-12-31-z99
import { expect, it } from "vitest";
import { navGroup, navGroups, routes } from "./index.ts";

it("has a page for each item of the bar", () => {
  const paths = routes.map(({ path }) => path);
  expect(navGroup.items.filter(({ href }) => !paths.includes(href))).toEqual([]);
});

it("names each item in English, with the same ids and addresses", () => {
  const places = (language: "de" | "en") =>
    navGroups[language].items.map(({ id, href }) => ({ id, href }));
  expect(places("en")).toEqual(places("de"));
  expect(navGroups.en.items.every(({ label }) => label)).toBe(true);
});
