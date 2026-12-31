// id: ADR-0004
import fs from "node:fs";
import path from "node:path";
import { afterEach, expect, it, vi } from "vitest";
import { tempFolder } from "../testing/tempFolder.ts";
import { keepFolderPrivate } from "./ownerOnly.ts";

const modeOf = (file: string) => fs.statSync(file).mode & 0o777;

function openFolder() {
  const folder = tempFolder();
  const file = path.join(folder, "tx_2026-03.json");
  fs.writeFileSync(file, "[]");
  fs.chmodSync(file, 0o644);
  fs.chmodSync(folder, 0o755);
  return { folder, file };
}

afterEach(() => vi.restoreAllMocks());

it("takes the data folder and its files from other accounts", () => {
  const { folder, file } = openFolder();
  keepFolderPrivate(folder);
  expect(modeOf(folder)).toBe(0o700);
  expect(modeOf(file)).toBe(0o600);
});

it("goes on when the file system refuses, and says so in the log", () => {
  const { folder } = openFolder();
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  vi.spyOn(fs, "chmodSync").mockImplementation(() => {
    throw Object.assign(new Error("no"), { code: "EPERM" });
  });
  keepFolderPrivate(folder);
  expect(String(log.mock.calls[0]![0])).toContain("EPERM");
});
