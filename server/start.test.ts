// id: ADR-0004
// id: ADR-2026-12-31-z99
import fs from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ask } from "./testing/client.ts";
import { PAGE_TEXT, runningServer } from "./testing/runningServer.ts";
import { tempFolder } from "./testing/tempFolder.ts";
import { signInLink } from "./access/signInLink.ts";
import { SESSION_LIFETIME_MS, signCode, tokenLabel } from "./access/signedCode.ts";

const DAY_MS = 24 * 60 * 60 * 1000;

let folder: string;
const tokenFile = () => path.join(folder, "token");
const token = () => fs.readFileSync(tokenFile(), "utf8").trim();
const bearer = (secret: string) => ({ authorization: `Bearer ${secret}` });
const alone = () => runningServer({ FINANCE_DIR: folder });
const inPod = () => runningServer({ ORGME_SUBSYSTEM_DIR: folder });

beforeEach(() => {
  vi.resetModules();
  vi.useFakeTimers({ toFake: ["Date"] });
  folder = tempFolder();
});
afterEach(() => vi.useRealTimers());

describe("in the pod", () => {
  it("every route needs the token of the token file", async () => {
    const { base, log } = await inPod();
    expect(log).toEqual([`finance 1.2.3 at ${base}, data in ${folder}`]);
    for (const route of ["/health", "/tools", "/api/stats/dashboard", "/api/session", "/"]) {
      const answer = await ask(base, route);
      expect(answer.status).toBe(401);
      expect(answer.headers["www-authenticate"]).toBe("Bearer");
      expect(answer.json()).toEqual({ error: expect.any(String) });
    }
    expect((await ask(base, "/health", { headers: bearer("0".repeat(64)) })).status).toBe(401);
    expect((await ask(base, "/health", { headers: bearer(token()) })).json()).toEqual({
      name: "finance",
      version: "1.2.3",
      contract: 4,
      tools: true,
    });
  });

  it("takes no cookie, and no sign-in", async () => {
    const { base } = await inPod();
    const cookie = `__Host-finance-${tokenLabel(token())}=${signCode(token(), "session", Date.now())}`;
    expect((await ask(base, "/tools", { headers: { cookie } })).status).toBe(401);
    const session = await ask(base, "/api/session", { headers: bearer(token()) });
    expect(session.status).toBe(404);
  });

  it("answers the tools, and runs each one at its path", async () => {
    const { base } = await inPod();
    const headers = bearer(token());
    const { tools } = (await ask(base, "/tools", { headers })).json() as {
      tools: { name: string; path: string }[];
    };
    expect(tools).toHaveLength(25);
    const overview = tools.find((t) => t.name === "get_depot_overview")!;
    const answer = await ask(base, overview.path, { headers, body: {} });
    expect(answer.status).toBe(200);
    expect(answer.json()).toMatchObject({ positions: [] });
    const refused = await ask(base, "/api/assistant/get_month_overview", { headers, body: {} });
    expect(refused.status).toBe(422);
    expect(refused.json()).toEqual({ error: expect.any(String) });
    expect((await ask(base, "/api/assistant/nothing", { headers, body: {} })).status).toBe(404);
  });

  it("uses the token file that OrgMe names", async () => {
    const other = path.join(tempFolder(), "secret");
    fs.writeFileSync(other, `${"a".repeat(64)}\n`, { mode: 0o600 });
    const { base } = await runningServer({ ORGME_SUBSYSTEM_DIR: folder, ORGME_TOKEN_FILE: other });
    expect((await ask(base, "/health", { headers: bearer("a".repeat(64)) })).status).toBe(200);
    expect(fs.existsSync(tokenFile())).toBe(false);
  });
});

describe("the files of a start", () => {
  it("are the token, the certificate, and the first categories", async () => {
    await alone();
    expect(fs.readFileSync(tokenFile(), "utf8")).toMatch(/^[0-9a-f]{64}\n$/);
    for (const file of ["token", "tls/key.pem"])
      expect(fs.statSync(path.join(folder, file)).mode & 0o777).toBe(0o600);
    expect(fs.existsSync(path.join(folder, "fdv2_cats.json"))).toBe(true);
  });

  it("a token that others can read, or a damaged one, stops the start", async () => {
    fs.writeFileSync(tokenFile(), `${"a".repeat(64)}\n`);
    fs.chmodSync(tokenFile(), 0o644);
    await expect(alone()).rejects.toThrow("chmod 600");
    fs.writeFileSync(tokenFile(), "secret-text\n");
    fs.chmodSync(tokenFile(), 0o600);
    await expect(alone()).rejects.toThrow(/^(?!.*secret-text).*no valid token/);
  });
});

describe("alone, without a sign-in", () => {
  it("shows the page and /health, and nothing with data", async () => {
    const { base } = await alone();
    for (const view of ["/", "/depot", "/statistik/monat"]) {
      const answer = await ask(base, view);
      expect(answer.text).toBe(PAGE_TEXT);
      expect(answer.headers["content-security-policy"]).toContain("default-src 'self'");
    }
    expect((await ask(base, "/missing.js")).status).toBe(404);
    expect((await ask(base, "/health")).status).toBe(200);
    expect((await ask(base, "/api/session")).json()).toEqual({ signedIn: false });
    for (const route of ["/tools", "/api/stats/dashboard", "/API/kv/fdv2_cats", "/api/nothing"])
      expect((await ask(base, route)).status).toBe(401);
  });

  it("refuses a request that names another host or comes from another page", async () => {
    const { base } = await alone();
    const headers = bearer(token());
    const foreignHost = { ...headers, host: "evil.example" };
    expect((await ask(base, "/health", { headers: foreignHost })).status).toBe(403);
    const foreignPage = { ...headers, origin: "https://evil.example" };
    const answer = await ask(base, "/api/recategorize", {
      method: "POST",
      headers: foreignPage,
      body: {},
    });
    expect(answer.status).toBe(403);
  });
});

describe("the sign-in link", () => {
  const codeOf = (link: string) => link.split("#sign-in=")[1]!;
  const postCode = (base: string, code: unknown) => ask(base, "/api/session", { body: { code } });

  async function signedIn(base: string): Promise<string> {
    const answer = await postCode(base, codeOf(signInLink(tokenFile(), base, Date.now())));
    expect(answer.status).toBe(201);
    return answer.headers["set-cookie"]![0]!;
  }

  const read = (base: string, cookie: string) =>
    ask(base, "/api/kv/fdv2_cats", { headers: { cookie: `other=1; ${cookie.split(";")[0]}` } });

  it("signs the browser in with a cookie that no script can read", async () => {
    const { base } = await alone();
    const cookie = await signedIn(base);
    expect(cookie).toMatch(/^__Host-finance-.*HttpOnly; Secure; SameSite=Strict/);
    expect((await read(base, cookie)).status).toBe(200);
  });

  it("has the address of the browser and does not hold the token", () => {
    const link = signInLink(tokenFile(), "https://127.0.0.1:8452", Date.now());
    expect(link).toMatch(/^https:\/\/127\.0\.0\.1:8452\/#sign-in=\d{13}\.[0-9a-f]{64}$/);
    expect(link).not.toContain(token());
  });

  it("ends after 10 minutes, and no other code signs in", async () => {
    const { base } = await alone();
    const code = codeOf(signInLink(tokenFile(), base, Date.now()));
    const later = String(Date.now() + DAY_MS) + code.slice(13);
    const foreign = signCode("0".repeat(64), "link", Date.now());
    const session = signCode(token(), "session", Date.now());
    for (const wrong of [later, foreign, session, "", "x"])
      expect((await postCode(base, wrong)).status).toBe(401);
    expect((await postCode(base, 5)).status).toBe(400);
    vi.setSystemTime(Date.now() + 10 * 60 * 1000);
    expect((await postCode(base, code)).status).toBe(401);
  });

  it("signs in for 90 days after the last use, with a new cookie once a day", async () => {
    const { base } = await alone();
    const first = await signedIn(base);
    expect((await read(base, first)).headers["set-cookie"]).toBeUndefined();
    vi.setSystemTime(Date.now() + 2 * DAY_MS);
    const second = (await read(base, first)).headers["set-cookie"]![0]!;
    vi.setSystemTime(Date.now() + SESSION_LIFETIME_MS - DAY_MS);
    expect((await read(base, first)).status).toBe(401);
    expect((await read(base, second)).status).toBe(200);
  });

  it("signs out at once when the token file is deleted", async () => {
    const { base } = await alone();
    const cookie = await signedIn(base);
    fs.rmSync(tokenFile());
    expect((await read(base, cookie)).status).toBe(401);
  });
});
