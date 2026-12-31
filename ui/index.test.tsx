// id: ADR-2026-12-31-z99
import { render, screen, waitFor } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { navGroup, navGroups, routes } from "./index.ts";

const charts = vi.hoisted(() => ({ loaded: false }));
vi.mock("recharts", async (original) => {
  charts.loaded = true;
  return original();
});

it("loads the chart library with the first page, not with the bar", async () => {
  expect(charts.loaded).toBe(false);
  vi.stubGlobal(
    "fetch",
    vi.fn(() => new Promise(() => {})),
  );
  const Dashboard = routes[0].Page;
  render(<Dashboard apiBase="/api" language="en" />);
  expect(screen.getByRole("status").textContent).toBe("Loading…");
  await waitFor(() => expect(charts.loaded).toBe(true));
  vi.unstubAllGlobals();
});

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
