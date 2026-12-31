// id: ADR-0004
import fs from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { tempFolder } from "./testing/tempFolder.ts";

const argv = process.argv;
const umask = process.umask();
let folder: string;
let printed: string[];
let refused: string[];

beforeEach(() => {
  folder = tempFolder();
  vi.stubEnv("FINANCE_DIR", folder);
  printed = [];
  refused = [];
  vi.spyOn(console, "log").mockImplementation((text) => void printed.push(String(text)));
  vi.spyOn(console, "error").mockImplementation((text) => void refused.push(String(text)));
  // A worker of the test runner must not change the mask of the process.
  vi.spyOn(process, "umask").mockReturnValue(umask);
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  process.argv = argv;
  process.exitCode = undefined;
});

/** Runs the program as `node main.js <args>`, until it printed something. */
async function run(...args: string[]): Promise<void> {
  process.argv = ["node", "main.js", ...args];
  vi.resetModules();
  await import("./main.ts");
  await vi.waitFor(() => expect(printed.length + refused.length).toBeGreaterThan(0));
}

describe("the command sign-in", () => {
  it("prints a link to the given address, on its own line", async () => {
    await run("sign-in", "https://127.0.0.1:8452");
    expect(printed[0]!.split("\n")[1]).toMatch(
      /^https:\/\/127\.0\.0\.1:8452\/#sign-in=\d{13}\.[0-9a-f]{64}$/,
    );
    expect(process.umask).toHaveBeenCalledWith(0o077);
    expect(process.exitCode).toBeUndefined();
  });

  it("names a damaged token file and prints no link", async () => {
    fs.writeFileSync(path.join(folder, "token"), "damaged", { mode: 0o600 });
    await run("sign-in");
    expect(printed).toEqual([]);
    expect(refused[0]).toContain(path.join(folder, "token"));
    expect(refused[0]).not.toContain("damaged");
    expect(process.exitCode).toBe(1);
  });

  it("shows the code and no text of the runtime for another failure", async () => {
    await run("sign-in", "no-address");
    expect(refused[0]).toContain("ERR_INVALID_URL");
    expect(refused[0]).not.toContain("no-address");
    expect(process.exitCode).toBe(1);
  });
});

it("names an unknown option", async () => {
  await run("--nothing");
  expect(refused[0]).toContain("--nothing");
  expect(process.exitCode).toBe(1);
});

it("prints the help", async () => {
  await run("--help");
  expect(printed[0]).toContain("Usage:");
});
