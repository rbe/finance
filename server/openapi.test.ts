// id: ADR-2026-12-31-z99
import fs from "node:fs";
import path from "node:path";
import { expect, it } from "vitest";
import type { LoginClient } from "./access/loginService.ts";
import { createApp } from "./app.ts";

interface Layer {
  regexp: RegExp;
  route?: { path: string; methods: Record<string, boolean> };
  handle: { stack?: Layer[] };
}

/** The mount path of a router, which Express 4 keeps only as a pattern. */
const mountPath = ({ regexp }: Layer) =>
  regexp.source === "^\\/?(?=\\/|$)"
    ? ""
    : regexp.source.replace(/^\^/, "").replace("\\/?(?=\\/|$)", "").replaceAll("\\/", "/");

function routes(layers: readonly Layer[], prefix = ""): string[] {
  return layers.flatMap((layer) => {
    const { route } = layer;
    if (!route) return routes(layer.handle.stack ?? [], prefix + mountPath(layer));
    const pathname = (prefix + route.path).replace(/(.)\/$/, "$1").replace(/:(\w+)/g, "{$1}");
    return Object.keys(route.methods).map((method) => `${method} ${pathname}`);
  });
}

function routesOfApp(inPod: boolean, login: LoginClient | null = null): string[] {
  const parts = { version: "1", tokenFile: "none", inPod, login, page: () => null };
  const { _router } = createApp(parts) as unknown as { _router: { stack: Layer[] } };
  return routes(_router.stack).filter((route) => route !== "get *");
}

const contract = JSON.parse(
  fs.readFileSync(path.join(import.meta.dirname, "../shared/openapi.json"), "utf8"),
) as { paths: Record<string, object> };

const described = Object.entries(contract.paths).flatMap(([pathname, operations]) =>
  Object.keys(operations).map((method) => `${method} ${pathname}`),
);

it("shared/openapi.json describes each route of the server, and no other", () => {
  expect([...new Set(routesOfApp(false))].sort()).toEqual(described.sort());
});

it("the pod has every route except the sign-in", () => {
  const expected = described.filter((route) => !route.endsWith("/api/session"));
  expect([...new Set(routesOfApp(true))].sort()).toEqual(expected.sort());
});

// id: ADR-0004
it("the login service adds only its two pages", () => {
  const login = { folder: "none", address: "https://127.0.0.1:1" };
  const added = ["get /login", "get /login/callback"];
  expect([...new Set(routesOfApp(false, login))].sort()).toEqual([...described, ...added].sort());
});
