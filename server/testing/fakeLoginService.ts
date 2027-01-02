import { once } from "node:events";
import fs from "node:fs";
import https from "node:https";
import type { AddressInfo } from "node:net";
import path from "node:path";
import {
  LOGIN_CLIENT_DIR_VARIABLE,
  LOGIN_CLIENT_FILES,
  LOGIN_URL_VARIABLE,
} from "@rbe/orgme-contract";
import express from "express";
import { onTestFinished } from "vitest";
import { ensureServerCertificate } from "../core/tlsCert.ts";
import { tempFolder } from "./tempFolder.ts";

const SECRET = "5".repeat(64);

export interface FakeLoginService {
  /** The one code that it takes, and the token that it gives for it. */
  code: string;
  token: string;
  active: boolean;
  /** The forms of `/token`, and the number of questions about a token. */
  exchanges: Record<string, string>[];
  questions: number;
  /** The variables that connect Finanzen to it. */
  env: NodeJS.ProcessEnv;
  stop(): void;
}

/** The login service of rbe/orgme-login as the server of Finanzen sees it. It stops after the test. */
export async function fakeLoginService(): Promise<FakeLoginService> {
  const folder = tempFolder();
  const certPath = path.join(folder, LOGIN_CLIENT_FILES.cert);
  const tls = ensureServerCertificate({ certPath, keyPath: path.join(folder, "key.pem") });
  fs.writeFileSync(path.join(folder, LOGIN_CLIENT_FILES.secret), `${SECRET}\n`);
  const app = express();
  const server = https.createServer(tls, app).listen(0, "127.0.0.1");
  await once(server, "listening");
  const stop = () => {
    server.close();
    server.closeAllConnections();
  };
  onTestFinished(stop);
  const { port } = server.address() as AddressInfo;
  const service: FakeLoginService = {
    code: "the-code",
    token: "the-token",
    active: true,
    exchanges: [],
    questions: 0,
    env: {
      [LOGIN_CLIENT_DIR_VARIABLE]: folder,
      [LOGIN_URL_VARIABLE]: `https://127.0.0.1:${port}`,
    },
    stop,
  };

  const basic = Buffer.from(`finance:${SECRET}`).toString("base64");
  app.get("/health", (_req, res) => void res.json({ name: "login" }));
  app.use(express.urlencoded({ extended: false }), (req, res, next) => {
    if (req.headers.authorization === `Basic ${basic}`) return next();
    res.status(401).json({ error: "invalid_client" });
  });
  app.post("/token", (req, res) => {
    const form = req.body as Record<string, string>;
    service.exchanges.push(form);
    if (form.code !== service.code) return void res.status(400).json({ error: "invalid_grant" });
    res.json({ access_token: service.token, token_type: "Bearer" });
  });
  app.post("/introspection", (req, res) => {
    service.questions++;
    const { token } = req.body as Record<string, string>;
    res.json({ active: service.active && token === service.token });
  });
  return service;
}
