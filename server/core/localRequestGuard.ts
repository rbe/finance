/**
 * Keeps foreign web pages away from the API when Finanzen runs alone
 * (ADR-0004 decision 9). A page of another site can reach a loopback address
 * from the browser of the owner, with a host name that it points at 127.0.0.1
 * or with a form post. So each request must name a loopback host in `Host`,
 * and a request that changes data and carries an `Origin` must come from the
 * page that `Host` names, with the same port. A request without `Origin`
 * (curl, scripts) is no browser page and passes this check. The sign-in comes
 * after it (`server/access/`, ADR-0004 decision 12). In the pod only OrgMe
 * calls, with the token, and this guard does not run.
 */

import type { NextFunction, Request, Response } from "express";

/** Host names that always mean this machine. */
const LOOPBACK_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);

/** Methods that must not change state (RFC 9110 § 9.2.1). */
const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

export const FOREIGN_HOST_ERROR =
  "Zugriff verweigert — Finanzen beantwortet nur Anfragen an localhost oder 127.0.0.1";

export const FOREIGN_ORIGIN_ERROR =
  "Anfrage einer fremden Webseite abgelehnt — Änderungen sind nur aus Finanzen selbst möglich";

/**
 * The parsed value, or `null` when it does not parse. Goes through
 * `URL` so `LOCALHOST:8175`, `[::1]:8765` and userinfo tricks
 * (`localhost@evil.example` names `evil.example`) are read the way a browser
 * reads them.
 */
function parsedUrl(value: string): URL | null {
  try {
    return new URL(value);
  } catch {
    return null;
  }
}

function isLoopbackHost(host: string | undefined): boolean {
  const url = host ? parsedUrl(`http://${host}`) : null;
  return url !== null && LOOPBACK_HOSTS.has(url.hostname);
}

/** Whether `origin` is the page that `host` names. The scheme gives a missing port. */
function isOwnOrigin(origin: string, host: string): boolean {
  const from = parsedUrl(origin);
  return from !== null && from.host === parsedUrl(`${from.protocol}//${host}`)?.host;
}

function reject(req: Request, res: Response, what: string, error: string) {
  // JSON.stringify: both values come from the request and must not be able to
  // forge extra log lines.
  console.warn(
    `[security] 403 ${req.method} ${req.path}: ${what} ${JSON.stringify(
      what === "Host" ? req.headers.host : req.headers.origin,
    )}`,
  );
  res.status(403).json({ error });
}

export function localRequestGuard(req: Request, res: Response, next: NextFunction): void {
  const { host = "", origin } = req.headers;
  if (!isLoopbackHost(host)) {
    return reject(req, res, "Host", FOREIGN_HOST_ERROR);
  }
  if (origin !== undefined && !SAFE_METHODS.has(req.method) && !isOwnOrigin(origin, host)) {
    return reject(req, res, "Origin", FOREIGN_ORIGIN_ERROR);
  }
  next();
}
