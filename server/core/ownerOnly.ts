import fs from "node:fs";
import path from "node:path";
import { logFailure } from "./logFailure.ts";

const OTHERS_MASK = 0o077;

function takeFromOthers(file: string): void {
  const mode = fs.statSync(file).mode & 0o777;
  if ((mode & OTHERS_MASK) !== 0) fs.chmodSync(file, mode & ~OTHERS_MASK);
}

/**
 * Only the account of the owner may read the data folder (ADR-0004 decision 8).
 * An earlier version wrote the files with the mode of the system. A file system
 * without modes must not stop the start, so a failure goes to the log.
 */
export function keepFolderPrivate(folder: string): void {
  const files = fs.readdirSync(folder).filter((name) => name.endsWith(".json"));
  try {
    [folder, ...files.map((name) => path.join(folder, name))].forEach(takeFromOthers);
  } catch (error) {
    logFailure("[ledger] Other accounts may read the data folder, its mode did not change", error);
  }
}
