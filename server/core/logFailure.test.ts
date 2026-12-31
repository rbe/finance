// id: ADR-0004
import { describe, expect, it } from "vitest";
import { describeFailure } from "./logFailure.ts";

describe("describeFailure", () => {
  it("names the error, its code, its places, and its cause, and quotes no message", () => {
    const cause = Object.assign(new SyntaxError('"Gehalt ACME" is not valid JSON'), {
      code: "ERR_PARSE",
    });
    const text = describeFailure(new TypeError("DE00 1234\n  at Gehalt ACME", { cause }));
    expect(text).toMatch(/^TypeError\n\s+at .*logFailure\.test\.ts/);
    expect(text).toContain("caused by SyntaxError ERR_PARSE");
    expect(text).not.toMatch(/Gehalt|DE00/);
  });

  it("names the file of a failed read without its folder", () => {
    const error = Object.assign(new Error("EACCES: /home/owner/tx_2026-03.json"), {
      code: "EACCES",
      path: "/home/owner/tx_2026-03.json",
    });
    expect(describeFailure(error).split("\n")[0]).toBe("Error EACCES tx_2026-03.json");
  });

  it("does not quote a thrown text", () => {
    expect(describeFailure("DE00 1234")).toBe("a thrown string");
  });
});
