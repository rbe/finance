// id: ADR-0003
// id: ADR-0004
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { MockInstance } from "vitest";
import express from "express";
import fs from "fs";
import os from "os";
import path from "path";
import type { AddressInfo } from "net";
import type { Server } from "http";
import type { ApiErrorBody } from "../../shared/kernel/types.ts";

/**
 * `POST /api/import/parse` failure copy (ORGME-ERROR-LEAK).
 *
 * `Import.tsx` prints this route's `{ error }` per file, so the response is
 * user-facing text. `@xmldom/xmldom` throws its own structural message naming
 * elements out of the document being parsed, and the handler used to forward
 * it verbatim — content out of the user's bank statement, in a UI string.
 */
async function startImportServer(root: string) {
  vi.resetModules();
  const { setLedgerDataRoot } = await import("../core/ledgerDataRoot.ts");
  setLedgerDataRoot(root);
  fs.mkdirSync(root, { recursive: true });

  const { importRouter } = await import("./importRoutes.ts");
  const app = express();
  app.use("/api/import", importRouter);

  const server: Server = await new Promise((resolve) => {
    const s = app.listen(0, "127.0.0.1", () => resolve(s));
  });
  const { port } = server.address() as AddressInfo;
  return { server, baseUrl: `http://127.0.0.1:${port}` };
}

describe("POST /api/import/parse — failure copy leaks nothing", () => {
  let tmpDir: string;
  let server: Server;
  let baseUrl: string;
  let errorSpy: MockInstance<typeof console.error>;

  beforeEach(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "finance-import-"));
    errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    ({ server, baseUrl } = await startImportServer(tmpDir));
  });

  afterEach(async () => {
    await new Promise<void>((r) => server.close(() => r()));
    fs.rmSync(tmpDir, { recursive: true, force: true });
    errorSpy.mockRestore();
    vi.restoreAllMocks();
  });

  const parse = (xml: string) =>
    fetch(`${baseUrl}/api/import/parse`, {
      method: "POST",
      headers: { "Content-Type": "application/xml" },
      body: xml,
    });

  it("answers 422 with German copy that quotes nothing from the file", async () => {
    // The element names are the give-away: xmldom's own message is
    // `Opening and ending tag mismatch: "Kontoinhaber" != "Auszug"`, so if any
    // of these strings appears in the body, the file's content leaked.
    const res = await parse(
      `<?xml version="1.0"?><Auszug><Kontoinhaber>Erika Mustermann</Kontoinhaber><Betrag>-1234,56</Betrag></Auszug`,
    );

    expect(res.status).toBe(422);
    const { error } = (await res.json()) as ApiErrorBody;
    expect(error).toBe(
      "Datei ist kein gültiges XML — bitte den Kontoauszug erneut aus dem Online-Banking exportieren",
    );
    for (const leaked of [
      "Kontoinhaber",
      "Erika Mustermann",
      "Auszug",
      "Betrag",
      "1234,56",
      "mismatch",
    ]) {
      expect(error).not.toContain(leaked);
    }
  });

  it("still logs the real reason server-side, so the detail is not lost", async () => {
    await parse(`<?xml version="1.0"?><A><B></A>`);
    expect(errorSpy).toHaveBeenCalled();
  });

  it("sanitises an unexpected failure too, not just a parse error", async () => {
    // The other branch: anything that is NOT a CamtParseError is a bug in us,
    // and its message can carry internals. Forced here rather than inferred —
    // a conditional assertion would pass vacuously if the branch never ran.
    await new Promise<void>((r) => server.close(() => r()));
    vi.resetModules();
    const { setLedgerDataRoot } = await import("../core/ledgerDataRoot.ts");
    setLedgerDataRoot(tmpDir);
    vi.doMock("./camtParser.ts", async () => {
      const real = await vi.importActual<typeof import("./camtParser.ts")>("./camtParser.ts");
      return {
        ...real,
        parseCAMTV8: () => {
          throw new Error("ENOENT /Users/owner/Documents/OrgMe/finance/secret");
        },
      };
    });
    const { importRouter } = await import("./importRoutes.ts");
    const app = express();
    app.use("/api/import", importRouter);
    server = await new Promise((resolve) => {
      const s2 = app.listen(0, "127.0.0.1", () => resolve(s2));
    });
    baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

    const res = await parse(`<?xml version="1.0"?><Document></Document>`);

    expect(res.status).toBe(422);
    const { error } = (await res.json()) as ApiErrorBody;
    expect(error).toBe("Datei konnte nicht gelesen werden — Details stehen im Server-Log");
    expect(error).not.toContain("ENOENT");
    expect(error).not.toContain("/Users/rbe");
    expect(errorSpy).toHaveBeenCalled();
    vi.doUnmock("./camtParser.ts");
  });

  it("keeps the empty-file case on its own 400 message", async () => {
    const res = await parse("");
    expect(res.status).toBe(400);
    const { error } = (await res.json()) as ApiErrorBody;
    expect(error).toContain("Leere oder unlesbare XML-Datei");
  });
});
