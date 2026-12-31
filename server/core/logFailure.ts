/**
 * The log line of a failure (ADR-0004 decision 8). The message of an error can
 * quote a bank file or a data file, and an address can hold an IBAN, so the log
 * gets neither. The name, the code, the file, and the place in the code find the
 * fault.
 */

import path from "node:path";

const PLACE_COUNT = 5;

function placesOf(error: Error): string[] {
  // The message can have several lines. Only the lines behind it are places.
  const lines = (error.stack ?? "").split("\n");
  return lines.filter((line) => /^\s+at .*:\d+:\d+\)?$/.test(line)).slice(0, PLACE_COUNT);
}

/** An error without its message: `SyntaxError ERR_X`, then the places in the code. */
export function describeFailure(error: unknown): string {
  if (!(error instanceof Error)) return `a thrown ${typeof error}`;
  const { code, path: file } = error as NodeJS.ErrnoException;
  // The names of the data files are months and keys, so they are no content.
  const fileName = typeof file === "string" ? path.basename(file) : undefined;
  const name = [error.name, code, fileName].filter((part) => typeof part === "string").join(" ");
  const cause = error.cause === undefined ? [] : [`caused by ${describeFailure(error.cause)}`];
  return [name, ...placesOf(error), ...cause].join("\n");
}

/** `what` is text of the code. It may name a file or a month, and no content. */
export function logFailure(what: string, error: unknown): void {
  console.error(`${what}: ${describeFailure(error)}`);
}
