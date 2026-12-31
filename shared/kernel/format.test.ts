// id: ADR-0001
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

import { fmtDate, monthKey, monthLabel } from "./format.ts";

const FORMAT_MODULE = fileURLToPath(new URL("./format.ts", import.meta.url));

/**
 * `process.env.TZ` cannot be changed reliably once V8 has cached the zone, so
 * timezone-sensitive assertions run in a fresh child process with `TZ` set
 * before start — the same pattern as `dateKey.test.ts`. It is the only honest
 * way to test a helper whose bug only appears outside the machine's own zone.
 */
function runInTz(tz: string, body: string): string {
  return execFileSync(
    process.execPath,
    ["--input-type=module", "-e", `import * as f from ${JSON.stringify(FORMAT_MODULE)};\n${body}`],
    { env: { ...process.env, TZ: tz }, encoding: "utf8" },
  ).trim();
}

describe("fmtDate — German calendar dates", () => {
  it("renders a date key as DD.MM.YYYY", () => {
    expect(fmtDate("2026-03-15")).toBe("15.03.2026");
    expect(fmtDate("2026-01-01")).toBe("01.01.2026");
    expect(fmtDate("2026-12-31")).toBe("31.12.2026");
  });

  it("returns an empty string for absent input", () => {
    expect(fmtDate("")).toBe("");
    expect(fmtDate(null)).toBe("");
    expect(fmtDate(undefined)).toBe("");
  });

  it("returns an empty string rather than 'Invalid Date' for junk", () => {
    expect(fmtDate("not a date")).toBe("");
  });

  it("leaves the neighbouring helpers alone", () => {
    expect(monthKey("2026-03-15")).toBe("2026-03");
    expect(monthLabel("2026-03")).toBe("Mär 2026");
  });
});

describe("fmtDate — timezone independence (ORGME-DATE-UTC)", () => {
  // `new Date("2026-03-15")` is specified to parse a date-only ISO string as
  // UTC midnight, while `toLocaleDateString` renders in the LOCAL zone — so
  // the old implementation showed the previous day everywhere west of UTC.
  // This is the display path for the CAMT import preview, so it was the date
  // the user checked while deciding whether an import was correct.
  const body = `
    const legacy = (d) => new Date(d).toLocaleDateString("de-DE", {
      day: "2-digit", month: "2-digit", year: "numeric",
    });
    console.log(JSON.stringify({
      mid:          f.fmtDate("2026-03-15"),
      legacyMid:    legacy("2026-03-15"),
      newYear:      f.fmtDate("2026-01-01"),
      legacyNewYear: legacy("2026-01-01"),
    }));
  `;

  it("shows the key's own day in America/New_York (UTC−5/−4)", () => {
    const out = JSON.parse(runInTz("America/New_York", body));
    expect(out.mid).toBe("15.03.2026");
    // Regression witness: the old helper rendered the day before.
    expect(out.legacyMid).toBe("14.03.2026");
    expect(out.legacyMid).not.toBe(out.mid);
  });

  it("does not roll a New Year's Day booking back into the previous YEAR", () => {
    const out = JSON.parse(runInTz("America/New_York", body));
    expect(out.newYear).toBe("01.01.2026");
    expect(out.legacyNewYear).toBe("31.12.2025"); // wrong month AND wrong year
  });

  it("agrees in UTC−11, UTC, UTC+1 and UTC+14", () => {
    for (const tz of ["Pacific/Midway", "UTC", "Europe/Berlin", "Pacific/Kiritimati"]) {
      const out = JSON.parse(runInTz(tz, body));
      expect(out.mid).toBe("15.03.2026");
      expect(out.newYear).toBe("01.01.2026");
    }
  });

  it("matches the old output exactly in UTC and UTC+ zones — this is a bug fix, not a format change", () => {
    for (const tz of ["UTC", "Europe/Berlin", "Pacific/Kiritimati"]) {
      const out = JSON.parse(runInTz(tz, body));
      expect(out.mid).toBe(out.legacyMid);
      expect(out.newYear).toBe(out.legacyNewYear);
    }
  });

  it("still renders a full ISO timestamp in local time, where an offset really exists", () => {
    const tsBody = `
      console.log(JSON.stringify({
        berlinEvening: f.fmtDate("2026-03-15T23:30:00Z"),
      }));
    `;
    // 23:30Z on Mar 15 is 00:30 on Mar 16 in Berlin (CET, +1 in March).
    expect(JSON.parse(runInTz("Europe/Berlin", tsBody)).berlinEvening).toBe("16.03.2026");
    expect(JSON.parse(runInTz("UTC", tsBody)).berlinEvening).toBe("15.03.2026");
  });
});
