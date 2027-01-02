/**
 * Who may call the API (ADR-0004 decision 12). In the pod only OrgMe calls it,
 * with the token. Alone, the browser of the owner calls it too, with a cookie,
 * and a login service can say who is signed in (decision 13).
 */

import type { NextFunction, Request, RequestHandler, Response } from "express";
import { readAccessToken, sameSecret } from "./accessToken.ts";
import { cookieValue } from "./cookies.ts";
import { LOGIN_COOKIE } from "./loginRoutes.ts";
import { LoginServiceError, type LoginService } from "./loginService.ts";
import { continueSession } from "./sessionCookie.ts";

export const NOT_SIGNED_IN_ERROR = "Nicht angemeldet. Öffne den Anmelde-Link von „make sign-in“.";

export const LOGIN_NEEDED_ERROR = "Nicht angemeldet. Melde dich beim Anmeldedienst an.";

export const LOGIN_SILENT_ERROR = "Der Anmeldedienst antwortet nicht. „make run“ startet ihn.";

export const TOKEN_ERROR = "The token is missing or wrong.";

type MayPass = (req: Request, res: Response, token: string) => boolean;

function hasBearer(req: Request, token: string): boolean {
  const [, given] = /^Bearer +(\S+)$/i.exec(req.headers.authorization ?? "") ?? [];
  return given !== undefined && sameSecret(given, token);
}

function refuse(res: Response, error: string): void {
  res.setHeader("WWW-Authenticate", "Bearer");
  res.status(401).json({ error });
}

/** Reads the token at each request, so a deleted file signs out at once. */
function guard(tokenFile: string, mayPass: MayPass, error: string): RequestHandler {
  return (req: Request, res: Response, next: NextFunction) => {
    const token = readAccessToken(tokenFile);
    if (token !== null && mayPass(req, res, token)) return next();
    refuse(res, error);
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

/** Whether the cookie of this browser is a token that the login service calls active. */
export async function hasLogin(req: Request, service: LoginService): Promise<boolean> {
  const token = cookieValue(req, LOGIN_COOKIE);
  return token !== "" && (await service.isActive(token));
}

/** Alone, with a login service: the browser with its token, or a script with the token file. */
export function requireLogin(tokenFile: string, service: LoginService): RequestHandler {
  return (req, res, next) => {
    const token = readAccessToken(tokenFile);
    if (token !== null && hasBearer(req, token)) return next();
    hasLogin(req, service).then(
      (may) => (may ? next() : refuse(res, LOGIN_NEEDED_ERROR)),
      (error: unknown) => {
        if (!(error instanceof LoginServiceError)) return next(error);
        console.error(`[access] ${error.message}`);
        res.status(503).json({ error: LOGIN_SILENT_ERROR });
      },
    );
  };
}
