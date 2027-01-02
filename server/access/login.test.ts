// id: ADR-0004
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { startOptions } from "../options.ts";
import { type Answer, ask } from "../testing/client.ts";
import { type FakeLoginService, fakeLoginService } from "../testing/fakeLoginService.ts";
import { runningServer } from "../testing/runningServer.ts";
import { tempFolder } from "../testing/tempFolder.ts";

const MINUTE_MS = 60_000;
const DATA = "/api/stats/dashboard";

let folder: string;
let login: FakeLoginService;
let base: string;

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
  folder = tempFolder();
  login = await fakeLoginService();
  ({ base } = await runningServer({ FINANCE_DIR: folder, ...login.env }));
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const get = (route: string, headers: Record<string, string> = {}) => ask(base, route, { headers });

/** What the browser sends next: the cookies that the answer sets. */
const cookiesOf = ({ headers }: Answer) => ({
  cookie: (headers["set-cookie"] ?? []).map((line) => line.split(";")[0]).join("; "),
});

const queryOf = ({ headers }: Answer) => new URL(headers.location ?? "").searchParams;

const script = () => ({
  authorization: `Bearer ${fs.readFileSync(path.join(folder, "token"), "utf8").trim()}`,
});

async function signIn(to = "/buch") {
  const start = await get(`/login?to=${encodeURIComponent(to)}`);
  const state = queryOf(start).get("state") ?? "";
  const back = await get(`/login/callback?code=${login.code}&state=${state}`, cookiesOf(start));
  return { start, back, signedIn: cookiesOf(back) };
}

describe("the sign-in at the login service", () => {
  it("opens the page again that the owner wanted, with a token as a cookie", async () => {
    const { start, back, signedIn } = await signIn("/kat?id=food");
    expect(start.status).toBe(303);
    expect(start.headers.location).toMatch(/^https:\/\/localhost:8453\/auth\?/);
    const query = queryOf(start);
    expect(query.get("client_id")).toBe("finance");
    expect(query.get("redirect_uri")).toBe(`${base}/login/callback`);
    expect(back.headers.location).toBe("/kat?id=food");
    const [sent] = login.exchanges;
    expect(sent?.redirect_uri).toBe(query.get("redirect_uri"));
    const challenge = createHash("sha256").update(sent?.code_verifier ?? "");
    expect(challenge.digest("base64url")).toBe(query.get("code_challenge"));
    const cookie = back.headers["set-cookie"]?.find((line) => line.includes("the-token"));
    expect(cookie).toMatch(/^__Host-finance-login-token=the-token; /);
    for (const part of ["HttpOnly", "Secure", "SameSite=Lax", "Path=/"])
      expect(cookie).toContain(part);
    expect((await get(DATA, signedIn)).status).toBe(200);
  });

  it("goes back only to a page of Finanzen", async () => {
    for (const to of [
      "https://example.org",
      "//example.org",
      "/\\example.org",
      "/.//example.org",
      "/%2e//example.org",
      "/login?to=/login",
      `/${"a".repeat(200)}`,
    ])
      expect((await signIn(to)).back.headers.location).toBe("/");
  });

  it("goes from localhost to the address that the login service knows", async () => {
    const answer = await get("/login?to=/buch", { host: `localhost:${new URL(base).port}` });
    expect(answer.headers.location).toBe(`${base}/login?to=%2Fbuch`);
    expect((await get("/login", { host: "example.org" })).status).toBe(403);
  });

  it("refuses an answer that this browser did not ask for", async () => {
    const start = await get("/login");
    const state = queryOf(start).get("state") ?? "";
    const own = cookiesOf(start);
    const refused = [
      await get(`/login/callback?code=${login.code}&state=${state}`),
      await get(`/login/callback?code=${login.code}&state=other`, own),
      await get(`/login/callback?error=access_denied&state=${state}`, own),
      await get(`/login/callback?code=old&state=${state}`, own),
    ];
    for (const answer of refused) {
      expect(answer.status).toBe(400);
      expect(String(answer.headers["set-cookie"])).not.toContain("the-token");
    }
  });

  it("works in two tabs, and keeps only the three newest sign-ins that are not finished", async () => {
    const tabs = [await get("/login?to=/buch"), await get("/login?to=/depot")];
    const cookie = tabs.map((tab) => cookiesOf(tab).cookie).join("; ");
    for (const [index, page] of ["/buch", "/depot"].entries()) {
      const state = queryOf(tabs[index]!).get("state") ?? "";
      const back = await get(`/login/callback?code=${login.code}&state=${state}`, { cookie });
      expect(back.headers.location).toBe(page);
    }
    const open = [1, 2, 3, 4].map((n) => `__Host-finance-login-step-${n}=x`).join("; ");
    const cleared = ((await get("/login", { cookie: open })).headers["set-cookie"] ?? [])
      .filter((line) => line.includes("1970"))
      .map((line) => line.split("=")[0]);
    expect(cleared).toEqual(["__Host-finance-login-step-1", "__Host-finance-login-step-2"]);
  });
});

describe("a request to Finanzen with a login service", () => {
  it("needs the token of the browser, or the token file for a script", async () => {
    const wrong = { cookie: "__Host-finance-login-token=other" };
    for (const route of [DATA, "/tools", "/api/kv/fdv2_cats"]) {
      expect((await get(route)).status).toBe(401);
      expect((await get(route, wrong)).status).toBe(401);
      expect((await get(route, script())).status).toBe(200);
    }
    expect((await get("/health")).status).toBe(200);
  });

  it("is refused at most a minute after the sign-out, and asks once a minute", async () => {
    const { signedIn } = await signIn();
    await Promise.all([1, 2, 3].map(() => get(DATA, signedIn)));
    expect(login.questions).toBe(1);
    login.active = false;
    vi.setSystemTime(Date.now() + MINUTE_MS);
    expect((await get(DATA, signedIn)).status).toBe(401);
  });

  it("is refused with a reason while the service is silent", async () => {
    const { signedIn } = await signIn();
    login.stop();
    const answer = await get(DATA, signedIn);
    expect([answer.status, answer.json()]).toEqual([
      503,
      { error: "Der Anmeldedienst antwortet nicht. „make run“ startet ihn." },
    ]);
    expect((await get("/login")).status).toBe(503);
    expect(console.error).toHaveBeenCalledTimes(2);
    expect(vi.mocked(console.error).mock.calls.join()).not.toMatch(/the-token|5555/);
  });
});

describe("the session of the page", () => {
  const session = async (headers = {}) => (await get("/api/session", headers)).json();
  const address = "https://localhost:8453";

  it("names the login service, and whether it answers", async () => {
    expect(await session()).toEqual({ signedIn: false, login: { address, answers: true } });
    const { signedIn } = await signIn();
    expect(await session(signedIn)).toEqual({ signedIn: true, login: { address, answers: true } });
    login.stop();
    vi.setSystemTime(Date.now() + MINUTE_MS);
    expect(await session(signedIn)).toEqual({
      signedIn: false,
      login: { address, answers: false },
    });
  });

  it("takes no sign-in link of Finanzen", async () => {
    expect((await ask(base, "/api/session", { body: { code: "x" } })).status).toBe(404);
  });
});

describe("the variables of the login service", () => {
  it("connect only Finanzen that runs alone, over https", async () => {
    const env = { ORGME_LOGIN_CLIENT_DIR: "/login-client" };
    expect(startOptions([], env).login).toEqual({
      folder: "/login-client",
      address: "https://host.containers.internal:8453",
    });
    expect(startOptions([], { ...env, ORGME_SUBSYSTEM_DIR: "/pod" }).login).toBeNull();
    expect(startOptions([], {}).login).toBeNull();
    const http = { ...env, ORGME_LOGIN_URL: "http://127.0.0.1:1" };
    expect(() => startOptions([], http)).toThrow("ORGME_LOGIN_URL is not an https address");
  });
});
