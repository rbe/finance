/** The cookie of a signed-in browser (ADR-0004 decision 12). */

import type { Request, Response } from "express";
import {
  needsRenewal,
  remainingMs,
  SESSION_LIFETIME_MS,
  signCode,
  tokenLabel,
} from "./signedCode.ts";

/**
 * A browser shares the cookies of 127.0.0.1 between all ports. The label in
 * the name keeps the sign-in of another data folder, such as the demo data.
 * `__Host-` needs `Secure`. The server has HTTPS only.
 */
function cookieName(token: string): string {
  return `__Host-finance-${tokenLabel(token)}`;
}

function cookieValue(req: Request, name: string): string {
  const pairs = (req.headers.cookie ?? "").split(";").map((p) => p.trim());
  const pair = pairs.find((p) => p.startsWith(`${name}=`));
  return pair === undefined ? "" : pair.slice(name.length + 1);
}

export function startSession(res: Response, token: string): void {
  res.cookie(cookieName(token), signCode(token, "session", Date.now()), {
    httpOnly: true,
    sameSite: "strict",
    secure: true,
    path: "/",
    maxAge: SESSION_LIFETIME_MS,
  });
}

/** Whether the request has a valid cookie. Renews it at most once a day. */
export function continueSession(req: Request, res: Response, token: string): boolean {
  const code = cookieValue(req, cookieName(token));
  const remaining = remainingMs(token, "session", code, Date.now());
  if (remaining === 0) return false;
  if (needsRenewal(remaining)) startSession(res, token);
  return true;
}
