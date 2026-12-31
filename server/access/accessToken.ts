/**
 * The secret of the API (ADR-0004 decision 12), one token file with the form
 * of rule 5 of rbe/orgme-contract: 64 lower-case hexadecimal characters and one
 * line feed, mode `0600`. OrgMe sends it as a bearer token. Alone, it also
 * signs the links and the cookies of the browser. A secret never goes into a
 * log line or an error.
 */

import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import fs from "node:fs";
import path from "node:path";

const TOKEN_RE = /^[0-9a-f]{64}$/;
const OTHERS_MASK = 0o077;

/** An error whose text the terminal may show: it names a file and no content. */
export class AccessTokenError extends Error {}

/**
 * The secret, or `null` when the file is missing or holds anything but a
 * token. An empty or damaged file must open nothing, because the secret is
 * also the key of the signatures.
 */
export function readAccessToken(file: string): string | null {
  let text: string;
  try {
    text = fs.readFileSync(file, "utf8");
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw err;
  }
  const token = text.replace(/\n$/, "");
  return TOKEN_RE.test(token) ? token : null;
}

function createTokenFile(file: string): void {
  fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  try {
    fs.writeFileSync(file, `${randomBytes(32).toString("hex")}\n`, { flag: "wx", mode: 0o600 });
  } catch (err) {
    // OrgMe or an earlier start wrote it: it stays.
    if ((err as NodeJS.ErrnoException).code !== "EEXIST") throw err;
  }
}

/** The secret. Writes a missing file, and refuses one that others can read or that holds no token. */
export function ensureAccessToken(file: string): string {
  createTokenFile(file);
  if ((fs.statSync(file).mode & OTHERS_MASK) !== 0)
    throw new AccessTokenError(`Other accounts can read ${file}. Run: chmod 600 ${file}`);
  const token = readAccessToken(file);
  if (token === null)
    throw new AccessTokenError(
      `${file} holds no valid token. Delete the file and start Finanzen again.`,
    );
  return token;
}

const digest = (value: string) => createHash("sha256").update(value).digest();

/** Compares two secrets in constant time, also when their lengths differ. */
export function sameSecret(a: string, b: string): boolean {
  return timingSafeEqual(digest(a), digest(b));
}
