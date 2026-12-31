// id: ADR-0002
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import express from "express";
import fs from "fs";
import os from "os";
import path from "path";
import type { AddressInfo } from "net";
import type { Server } from "http";

/**
 * Mounts a fresh `kvRouter` (backed by `core/kv.ts`, which holds
 * module-scoped state) against a temp data root, listening on an ephemeral
 * loopback port. `vi.resetModules()` gives each test an isolated `db` /
 * `ledgerDataRoot` so tests don't leak state between each other.
 */
async function errorBody(res: Response): Promise<{ error?: string }> {
  return (await res.json()) as { error?: string };
}

async function startKvServer(root: string) {
  vi.resetModules();
  const { setLedgerDataRoot } = await import("../core/ledgerDataRoot.ts");
  setLedgerDataRoot(root);
  const { kvRouter } = await import("./routes.ts");

  const app = express();
  app.use(express.json());
  app.use("/api/kv", kvRouter);

  const server: Server = await new Promise((resolve) => {
    const s = app.listen(0, "127.0.0.1", () => resolve(s));
  });
  const { port } = server.address() as AddressInfo;
  return { server, baseUrl: `http://127.0.0.1:${port}` };
}

describe("kv routes (integration)", () => {
  let tmpDir: string;
  let server: Server;
  let baseUrl: string;

  beforeEach(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "finance-kv-routes-"));
    ({ server, baseUrl } = await startKvServer(tmpDir));
  });

  afterEach(() => {
    server.close();
  });

  it("round-trips a valid key through PUT then GET", async () => {
    const value = JSON.stringify([{ id: "food" }]);
    const put = await fetch(`${baseUrl}/api/kv/fdv2_cats`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ value }),
    });
    expect(put.status).toBe(200);

    const get = await fetch(`${baseUrl}/api/kv/fdv2_cats`);
    expect(get.status).toBe(200);
    expect(await get.json()).toEqual({ value });
    expect(fs.existsSync(path.join(tmpDir, "fdv2_cats.json"))).toBe(true);
  });

  it("returns null (200) for a missing but validly-shaped key", async () => {
    const res = await fetch(`${baseUrl}/api/kv/fdv2_missing`);
    expect(res.status).toBe(200);
    expect(await res.json()).toBeNull();
  });

  it("rejects an encoded path-traversal key on PUT with 400 and writes nothing outside the root", async () => {
    // Unique-per-run marker name so a reintroduced bug is caught here and
    // never leaves a stray file behind for other runs to trip over.
    const marker = `evil-${process.pid}-${Date.now()}`;
    const escapedTarget = path.join(path.dirname(path.dirname(tmpDir)), `${marker}.json`);
    const oneUpTarget = path.join(path.dirname(tmpDir), `${marker}.json`);
    try {
      const res = await fetch(`${baseUrl}/api/kv/..%2F..%2F${marker}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ value: JSON.stringify("pwned") }),
      });
      expect(res.status).toBe(400);
      expect((await errorBody(res)).error).toBeTruthy();
      expect(fs.existsSync(escapedTarget)).toBe(false);
      expect(fs.existsSync(oneUpTarget)).toBe(false);
    } finally {
      // Belt-and-braces cleanup in case the traversal fix regresses.
      for (const f of [escapedTarget, oneUpTarget]) {
        if (fs.existsSync(f)) fs.unlinkSync(f);
      }
    }
  });

  it("rejects an encoded path-traversal key on GET with 400", async () => {
    const res = await fetch(`${baseUrl}/api/kv/..%2F..%2Fevil`);
    expect(res.status).toBe(400);
  });

  it("rejects a reserved-prefix key (meta_) with 400 and does not touch the sidecar file", async () => {
    fs.writeFileSync(path.join(tmpDir, "meta_2026-07.json"), JSON.stringify([{ txId: "keepme" }]));
    const res = await fetch(`${baseUrl}/api/kv/meta_2026-07`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ value: JSON.stringify([]) }),
    });
    expect(res.status).toBe(400);
    const onDisk = JSON.parse(fs.readFileSync(path.join(tmpDir, "meta_2026-07.json"), "utf8"));
    expect(onDisk).toEqual([{ txId: "keepme" }]);
  });

  // The ledger's own month files are reserved too.
  it("rejects a reserved-prefix key (tx_) with 400 and does not touch the month file", async () => {
    fs.writeFileSync(
      path.join(tmpDir, "tx_2026-07.json"),
      JSON.stringify([{ txId: "keepme", amountCents: -1234 }]),
    );
    const res = await fetch(`${baseUrl}/api/kv/tx_2026-07`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ value: JSON.stringify([]) }),
    });
    expect(res.status).toBe(400);
    const onDisk = JSON.parse(fs.readFileSync(path.join(tmpDir, "tx_2026-07.json"), "utf8"));
    expect(onDisk).toEqual([{ txId: "keepme", amountCents: -1234 }]);
  });

  it("returns 400 (not 500) when the PUT body is missing `value`", async () => {
    const res = await fetch(`${baseUrl}/api/kv/fdv2_cats`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({}),
    });
    expect(res.status).toBe(400);
    expect((await errorBody(res)).error).toBeTruthy();
  });

  it("returns 400 (not 500) when `value` is not a string", async () => {
    const res = await fetch(`${baseUrl}/api/kv/fdv2_cats`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ value: 42 }),
    });
    expect(res.status).toBe(400);
  });

  it("returns 400 with a German message when `value` is a string but not JSON-encoded (old: kvSet's JSON.parse threw uncaught → 500)", async () => {
    const res = await fetch(`${baseUrl}/api/kv/fdv2_cats`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ value: "not json" }),
    });
    expect(res.status).toBe(400);
    expect((await errorBody(res)).error).toBe("value muss ein JSON-kodierter String sein");
  });

  it("still round-trips a valid JSON-encoded string value through PUT then a later GET (the new validation must not reject the happy path)", async () => {
    const value = JSON.stringify({ nested: [1, 2, 3], ok: true });
    const put = await fetch(`${baseUrl}/api/kv/fdv2_cat_rules`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ value }),
    });
    expect(put.status).toBe(200);

    const get = await fetch(`${baseUrl}/api/kv/fdv2_cat_rules`);
    expect(get.status).toBe(200);
    expect(await get.json()).toEqual({ value });
  });
});
