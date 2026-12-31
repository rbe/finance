/**
 * Who may call the API (ADR-0004 decision 12). In the pod only OrgMe calls it,
 * with the token. Alone, the browser of the owner calls it too, with a cookie.
 */

import type { NextFunction, Request, RequestHandler, Response } from "express";
import { readAccessToken, sameSecret } from "./accessToken.ts";
import { continueSession } from "./sessionCookie.ts";

export const NOT_SIGNED_IN_ERROR = "Nicht angemeldet. Öffne den Anmelde-Link von „make sign-in“.";

export const TOKEN_ERROR = "The token is missing or wrong.";

type MayPass = (req: Request, res: Response, token: string) => boolean;

function hasBearer(req: Request, token: string): boolean {
  const [, given] = /^Bearer +(\S+)$/i.exec(req.headers.authorization ?? "") ?? [];
  return given !== undefined && sameSecret(given, token);
}

/** Reads the token at each request, so a deleted file signs out at once. */
function guard(tokenFile: string, mayPass: MayPass, error: string): RequestHandler {
  return (req: Request, res: Response, next: NextFunction) => {
    const token = readAccessToken(tokenFile);
    if (token !== null && mayPass(req, res, token)) return next();
    res.setHeader("WWW-Authenticate", "Bearer");
    res.status(401).json({ error });
  };
}

/** The pod: every route needs the token (rules 2 and 5 of rbe/orgme-contract). */
export function requireToken(tokenFile: string): RequestHandler {
  return guard(tokenFile, (req, _res, token) => hasBearer(req, token), TOKEN_ERROR);
}

/** Alone: the browser with its cookie, or a script with the token. */
export function requireSignIn(tokenFile: string): RequestHandler {
  return guard(
    tokenFile,
    (req, res, token) => hasBearer(req, token) || continueSession(req, res, token),
    NOT_SIGNED_IN_ERROR,
  );
}
