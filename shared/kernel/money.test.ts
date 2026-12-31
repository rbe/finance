// id: ADR-0016
import { describe, expect, it } from "vitest";
import {
  centsToDecimalString,
  centsToGermanInput,
  fmtCents,
  parseDecimalToCents,
  parseGermanAmountToCents,
} from "./money.ts";

describe("parseDecimalToCents — machine decimal strings (ADR-0016)", () => {
  it("parses two-decimal amounts exactly, without a float round-trip", () => {
    expect(parseDecimalToCents("19.99")).toBe(1999);
    expect(parseDecimalToCents("0.01")).toBe(1);
    expect(parseDecimalToCents("0.10")).toBe(10);
    expect(parseDecimalToCents("12.34")).toBe(1234);
    expect(parseDecimalToCents("1000.00")).toBe(100_000);
  });

  it("beats the naive `parseFloat(s) * 100` on the classic case", () => {
    // The whole reason this function exists.
    expect(parseFloat("19.99") * 100).not.toBe(1999);
    expect(parseFloat("19.99") * 100).toBeCloseTo(1998.9999999999998, 10);
    expect(parseDecimalToCents("19.99")).toBe(1999);
    expect(Number.isInteger(parseDecimalToCents("19.99"))).toBe(true);
  });

  it("zero-pads a single fractional digit", () => {
    expect(parseDecimalToCents("1234.5")).toBe(123_450);
    expect(parseDecimalToCents("0.5")).toBe(50);
  });

  it("handles missing fractional parts and bare integers", () => {
    expect(parseDecimalToCents("1234")).toBe(123_400);
    expect(parseDecimalToCents("0")).toBe(0);
    expect(parseDecimalToCents("7.")).toBe(700);
    expect(parseDecimalToCents(".5")).toBe(50);
  });

  it("preserves sign", () => {
    expect(parseDecimalToCents("-19.99")).toBe(-1999);
    expect(parseDecimalToCents("-0.01")).toBe(-1);
    expect(parseDecimalToCents("+12.34")).toBe(1234);
    expect(parseDecimalToCents("-1234.5")).toBe(-123_450);
  });

  it("rounds a third fractional digit half-away-from-zero", () => {
    expect(parseDecimalToCents("1.005")).toBe(101);
    expect(parseDecimalToCents("1.004")).toBe(100);
    expect(parseDecimalToCents("-1.005")).toBe(-101);
    expect(parseDecimalToCents("19.999")).toBe(2000);
  });

  it("treats empty/absent input as zero and rejects non-numeric text", () => {
    expect(parseDecimalToCents("")).toBe(0);
    expect(parseDecimalToCents("   ")).toBe(0);
    expect(parseDecimalToCents(null)).toBe(0);
    expect(parseDecimalToCents(undefined)).toBe(0);
    expect(parseDecimalToCents("abc")).toBeNaN();
    expect(parseDecimalToCents("1,00")).toBeNaN(); // machine form uses "."
    expect(parseDecimalToCents("-")).toBeNaN();
    expect(parseDecimalToCents(".")).toBeNaN();
  });

  it("stays exact across a large sweep of two-decimal values", () => {
    for (let cents = -5000; cents <= 5000; cents++) {
      const s = centsToDecimalString(cents);
      expect(parseDecimalToCents(s)).toBe(cents);
    }
  });
});

describe("centsToDecimalString", () => {
  it("renders the canonical signed two-decimal machine form", () => {
    expect(centsToDecimalString(1999)).toBe("19.99");
    expect(centsToDecimalString(-1999)).toBe("-19.99");
    expect(centsToDecimalString(1)).toBe("0.01");
    expect(centsToDecimalString(-1)).toBe("-0.01");
    expect(centsToDecimalString(0)).toBe("0.00");
    expect(centsToDecimalString(123_450)).toBe("1234.50");
  });

  it("matches the pre-ADR-0016 `amount.toFixed(2)` on the float euro value", () => {
    // This equality is what keeps every CAMT fallback txId byte-stable across
    // the cents migration — the hashed amount string is unchanged.
    for (const euros of [
      0, 0.01, -0.01, 19.99, -19.99, 30, -30, 50, 950, 1234.5, -1234.5, 2000, 4.5, 100,
    ]) {
      const cents = Math.round(euros * 100);
      expect(centsToDecimalString(cents)).toBe(euros.toFixed(2));
    }
  });
});

describe("parseGermanAmountToCents — user input", () => {
  it("reads a comma as the decimal separator", () => {
    expect(parseGermanAmountToCents("12,34")).toBe(1234);
    expect(parseGermanAmountToCents("0,01")).toBe(1);
    expect(parseGermanAmountToCents("-49,99")).toBe(-4999);
    expect(parseGermanAmountToCents("1234,5")).toBe(123_450);
  });

  it("strips thousands dots when a decimal comma is present", () => {
    expect(parseGermanAmountToCents("1.234,56")).toBe(123_456);
    expect(parseGermanAmountToCents("-1.234.567,89")).toBe(-123_456_789);
  });

  it("reads full German groups without a comma as thousands", () => {
    expect(parseGermanAmountToCents("1.234")).toBe(123_400);
    expect(parseGermanAmountToCents("12.345.678")).toBe(1_234_567_800);
  });

  it("still accepts the machine form a user might type", () => {
    expect(parseGermanAmountToCents("12.34")).toBe(1234);
    expect(parseGermanAmountToCents("0.5")).toBe(50);
  });

  it("tolerates whitespace and a euro sign", () => {
    expect(parseGermanAmountToCents(" 12,34 € ")).toBe(1234);
    expect(parseGermanAmountToCents("1 234,56")).toBe(123_456);
  });

  it("returns null rather than 0 for empty or unparseable input", () => {
    expect(parseGermanAmountToCents("")).toBeNull();
    expect(parseGermanAmountToCents("   ")).toBeNull();
    expect(parseGermanAmountToCents(null)).toBeNull();
    expect(parseGermanAmountToCents("abc")).toBeNull();
    expect(parseGermanAmountToCents("12,")).toBe(1200);
  });

  it("round-trips through centsToGermanInput", () => {
    for (const cents of [0, 1, -1, 1234, -4999, 123_450, -100_000]) {
      expect(parseGermanAmountToCents(centsToGermanInput(cents))).toBe(cents);
    }
  });
});

describe("fmtCents — display boundary", () => {
  // Intl de-DE puts a NO-BREAK SPACE (U+00A0) before the currency sign.
  const nbsp = (s: string) => s.replace(/\u00a0/g, " ");

  it("formats integer cents as German currency", () => {
    expect(nbsp(fmtCents(1234))).toBe("12,34 €");
    expect(nbsp(fmtCents(1))).toBe("0,01 €");
    expect(nbsp(fmtCents(0))).toBe("0,00 €");
    expect(nbsp(fmtCents(123_456))).toBe("1.234,56 €");
  });

  it("uses a typographic minus for negatives and an optional explicit plus", () => {
    expect(nbsp(fmtCents(-1234))).toBe("−12,34 €");
    expect(nbsp(fmtCents(-1234, true))).toBe("−12,34 €");
    expect(nbsp(fmtCents(1234, true))).toBe("+12,34 €");
    expect(nbsp(fmtCents(0, true))).toBe("+0,00 €");
  });

  it("recovers the exact cent value for every value in a wide sweep", () => {
    for (let cents = -20_000; cents <= 20_000; cents += 7) {
      const shown = nbsp(fmtCents(cents)).replace(/[−\s€.]/g, "");
      expect(shown).toBe(centsToDecimalString(Math.abs(cents)).replace(".", ","));
    }
  });
});

describe("parseGermanAmountToCents — accepts the app's own rendered amount", () => {
  // `fmtCents` emits U+2212 MINUS SIGN (Intl's de-DE convention), not the
  // ASCII hyphen. The parser stripped only whitespace, NBSP and "€", so
  // copying an amount out of a transaction row and pasting it into an amount
  // field was rejected with no hint about why.

  it("round-trips every fmtCents output back to the same cents", () => {
    for (const cents of [
      0, 1, -1, -1999, 1999, 123_450, -123_450, -100_000, 1_234_567, -1_234_567,
    ]) {
      expect(parseGermanAmountToCents(fmtCents(cents))).toBe(cents);
    }
  });

  it("reads the U+2212 MINUS SIGN the formatter actually produces", () => {
    const rendered = fmtCents(-1999);
    // Witness: the sign really is U+2212, not "-" (U+002D).
    expect(rendered.codePointAt(0)).toBe(0x2212);
    expect(rendered.includes("-")).toBe(false);
    expect(parseGermanAmountToCents(rendered)).toBe(-1999);
    expect(parseGermanAmountToCents("−19,99 €")).toBe(-1999);
  });

  it("accepts hyphens a copy/paste can carry", () => {
    expect(parseGermanAmountToCents("‐19,99")).toBe(-1999); // U+2010 HYPHEN
    expect(parseGermanAmountToCents("‑19,99")).toBe(-1999); // U+2011 non-breaking
    expect(parseGermanAmountToCents("–19,99")).toBe(-1999); // U+2013 en dash
    expect(parseGermanAmountToCents("-19,99")).toBe(-1999); // ASCII, unchanged
  });

  it("also round-trips the signed (+) rendering", () => {
    expect(parseGermanAmountToCents(fmtCents(1999, true))).toBe(1999);
    expect(parseGermanAmountToCents(fmtCents(-1999, true))).toBe(-1999);
  });

  it("still returns null — not 0 — for input that is only a dash or junk", () => {
    // The null contract is relied on by callers; widening the sign class must
    // not turn unparseable text into a silent zero.
    expect(parseGermanAmountToCents("−")).toBeNull();
    expect(parseGermanAmountToCents("−−19,99")).toBeNull();
    expect(parseGermanAmountToCents("−abc")).toBeNull();
    expect(parseGermanAmountToCents("–")).toBeNull();
    expect(parseGermanAmountToCents("− €")).toBeNull();
  });
});
