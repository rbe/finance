import { CONTRACT_VERSION, type Health } from "@rbe/orgme-contract";
import express, { Router } from "express";
import type { Express, NextFunction, Request, Response } from "express";
import { requireSignIn, requireToken } from "./access/accessGuards.ts";
import { createSessionRouter } from "./access/sessionRoutes.ts";
import { ASSISTANT_PATH, assistantRouter, toolListRouter } from "./assistant/routes.ts";
import { apiErrorHandler } from "./core/errorHandler.ts";
import { localRequestGuard } from "./core/localRequestGuard.ts";
import { kvRouter } from "./kv/routes.ts";
import { depotRouter } from "./ledger/depotRoutes.ts";
import { importRouter } from "./ledger/importRoutes.ts";
import { recategorizeRouter } from "./ledger/recategorizeRoutes.ts";
import { recurringRouter } from "./ledger/recurringRoutes.ts";
import { txRouter } from "./ledger/routes.ts";
import { statsRouter } from "./ledger/statsRoutes.ts";
import type { ReadPageFile } from "./pageFiles.ts";

export interface AppParts {
  version: string;
  tokenFile: string;
  inPod: boolean;
  page: ReadPageFile;
}

const PAGE_POLICY =
  "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; frame-ancestors 'none'; base-uri 'none'";

function commonHeaders(_req: Request, res: Response, next: NextFunction): void {
  res.set({
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
    "Referrer-Policy": "no-referrer",
  });
  next();
}

/** `GET /health` (rule 2 of rbe/orgme-contract). It holds no data of the owner. */
function healthRouter(version: string): Router {
  const health: Health = { name: "finance", version, contract: CONTRACT_VERSION, tools: true };
  return Router().get("/health", (_req: Request, res: Response<Health>) => void res.json(health));
}

/** In the pod only OrgMe calls, so each request needs the token. */
function admitOrgMe(app: Express, { tokenFile, version }: AppParts): void {
  app.use(requireToken(tokenFile));
  app.use(healthRouter(version));
}

/** Alone, the page and `/health` are open, and everything with data needs a sign-in. */
function admitOwner(app: Express, { tokenFile, version }: AppParts): void {
  app.use(localRequestGuard);
  app.use(healthRouter(version));
  app.use("/api/session", createSessionRouter(tokenFile));
  app.use(["/api", "/tools"], requireSignIn(tokenFile));
}

function mountRoutes(app: Express): void {
  app.use("/api", express.json({ limit: "10mb" }));
  app.use(toolListRouter);
  app.use(ASSISTANT_PATH, assistantRouter);
  app.use("/api/kv", kvRouter);
  app.use("/api/tx", txRouter);
  app.use("/api/import", importRouter);
  app.use("/api/recategorize", recategorizeRouter);
  app.use("/api/recurring", recurringRouter);
  app.use("/api/stats", statsRouter);
  app.use("/api/depot", depotRouter);
  app.use("/api", (_req: Request, res: Response) => {
    res.status(404).json({ error: "Unbekannte API-Adresse" });
  });
}

/** A path without a file extension is a view of the page, which routes in the browser. */
function sendPage(read: ReadPageFile, req: Request, res: Response): void {
  const isView = !/\.[^/]*$/.test(req.path);
  const file = read(isView ? "/index.html" : req.path);
  if (!file) return void res.status(404).json({ error: "Unbekannte Adresse" });
  res.set("Content-Security-Policy", PAGE_POLICY).type(file.type).send(file.content);
}

export function createApp(parts: AppParts): Express {
  const app = express();
  app.disable("x-powered-by");
  app.use(commonHeaders);
  if (parts.inPod) admitOrgMe(app, parts);
  else admitOwner(app, parts);
  mountRoutes(app);
  app.get("*", (req: Request, res: Response) => sendPage(parts.page, req, res));
  app.use((_req: Request, res: Response) => {
    res.status(404).json({ error: "Unbekannte Adresse" });
  });
  app.use(apiErrorHandler);
  return app;
}
