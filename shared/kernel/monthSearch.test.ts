// id: ADR-0001
import { describe, expect, it } from "vitest";
import { monthLabelLong, parseMonthQuery, searchMonths, yearsOfMonths } from "./monthSearch.ts";

// The month picker narrows the server's `months` list (newest first) by what
// the person types. These cases are the forms the picker's hint names.

const MONTHS = ["2024-05", "2024-03", "2024-01", "2023-12", "2023-03", "2022-03"];

describe("searchMonths", () => {
  it("keeps every month for an empty query", () => {
    expect(searchMonths(MONTHS, "  ")).toEqual(MONTHS);
  });

  it("keeps the months of one year for a four-digit year", () => {
    expect(searchMonths(MONTHS, "2023")).toEqual(["2023-12", "2023-03"]);
  });

  it("keeps one month for a German month name and a year", () => {
    expect(searchMonths(MONTHS, "März 2024")).toEqual(["2024-03"]);
    expect(searchMonths(MONTHS, "maerz 2024")).toEqual(["2024-03"]);
    expect(searchMonths(MONTHS, "mär 24")).toEqual(["2024-03"]);
  });

  it("keeps one month for an English month name", () => {
    expect(searchMonths(MONTHS, "march 2024")).toEqual(["2024-03"]);
    expect(searchMonths(MONTHS, "Dec")).toEqual(["2023-12"]);
  });

  it("keeps that month of every year for a month name alone", () => {
    expect(searchMonths(MONTHS, "märz")).toEqual(["2024-03", "2023-03", "2022-03"]);
  });

  it("keeps every month whose name starts with the typed letters", () => {
    expect(searchMonths(MONTHS, "ma 2024")).toEqual(["2024-05", "2024-03"]);
  });

  it("reads numeric forms with dot, slash and hyphen", () => {
    expect(searchMonths(MONTHS, "03.2024")).toEqual(["2024-03"]);
    expect(searchMonths(MONTHS, "3/24")).toEqual(["2024-03"]);
    expect(searchMonths(MONTHS, "2024-03")).toEqual(["2024-03"]);
  });

  it("reads a two-digit number above 12 as a year", () => {
    expect(searchMonths(MONTHS, "22")).toEqual(["2022-03"]);
  });

  it("keeps no month for a query that names nothing", () => {
    expect(searchMonths(MONTHS, "xyz")).toEqual([]);
    expect(searchMonths(MONTHS, "2023 2024")).toEqual([]);
    expect(searchMonths(MONTHS, "1999")).toEqual([]);
  });
});

describe("parseMonthQuery", () => {
  it("returns null for a part that is no year, number or month name", () => {
    expect(parseMonthQuery("März!")).toBeNull();
  });
});

describe("monthLabelLong", () => {
  it("writes the full German month name and the year", () => {
    expect(monthLabelLong("2024-03")).toBe("März 2024");
  });
});

describe("yearsOfMonths", () => {
  it("lists each year once, newest first", () => {
    expect(yearsOfMonths(MONTHS)).toEqual([2024, 2023, 2022]);
  });
});
