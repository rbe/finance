// id: ADR-2026-12-31-z99
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { HELP, startOptions } from "./options.ts";

describe("the start options", () => {
  it("alone: its own folder, and the address of the arguments", () => {
    const options = startOptions(["--host", "0.0.0.0", "--port", "9000"], {});
    expect(options).toMatchObject({
      command: "serve",
      host: "0.0.0.0",
      port: 9000,
      folder: path.join(os.homedir(), ".local/share/finance"),
      inPod: false,
    });
    expect(startOptions([], { XDG_DATA_HOME: "/share" }).folder).toBe("/share/finance");
  });

  it("in the pod: the folder of OrgMe, 127.0.0.1, and the fixed port win", () => {
    const env = {
      ORGME_SUBSYSTEM_DIR: "/pod",
      FINANCE_DIR: "/data",
      FINANCE_HOST: "0.0.0.0",
      PORT: "8443",
    };
    expect(startOptions(["--port", "9000"], env)).toMatchObject({
      host: "127.0.0.1",
      port: 4176,
      folder: "/pod",
      inPod: true,
      tokenFile: "/pod/token",
      certPath: "/pod/tls/cert.pem",
      keyPath: "/pod/tls/key.pem",
    });
  });

  it("knows sign-in and help, and refuses anything else", () => {
    expect(startOptions(["sign-in", "https://127.0.0.1:1"], {})).toMatchObject({
      command: "sign-in",
      address: "https://127.0.0.1:1",
    });
    expect(startOptions(["-h"], {}).command).toBe("help");
    expect(HELP).toContain("ORGME_SUBSYSTEM_DIR");
    expect(() => startOptions(["other"], {})).toThrow("Unknown command: other");
    expect(() => startOptions(["--port", "x"], {})).toThrow("Invalid port: x");
  });

  it("refuses the token file of the pod without the folder of the pod", () => {
    expect(() => startOptions([], { ORGME_TOKEN_FILE: "/pod/token" })).toThrow(
      "ORGME_TOKEN_FILE needs ORGME_SUBSYSTEM_DIR",
    );
  });
});
