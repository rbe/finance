import os from "node:os";
import path from "node:path";
import { parseArgs } from "node:util";
import {
  SUBSYSTEM_DIR_VARIABLE,
  SUBSYSTEM_PORTS,
  TLS_CERT_FILE,
  TLS_KEY_FILE,
  TOKEN_FILE_NAME,
  TOKEN_FILE_VARIABLE,
} from "@rbe/orgme-contract";
import { StartError } from "./startError.ts";

// How Finanzen starts: alone, or in the pod of OrgMe (ADR-2026-12-31-z99).

export const DATA_DIR_VARIABLE = "FINANCE_DIR";

/** The address of `make run` in the browser. */
const DEFAULT_ADDRESS = "https://127.0.0.1:8452";

export interface StartOptions {
  command: "serve" | "sign-in" | "help";
  host: string;
  port: number;
  /** The folder of the ledger files, the token, and the certificate. */
  folder: string;
  /** True in the pod: only OrgMe calls, with the token. */
  inPod: boolean;
  tokenFile: string;
  certPath: string;
  keyPath: string;
  /** Where the browser of the owner opens Finanzen, for the sign-in link. */
  address: string;
}

export const HELP = `finance: ledger, bank imports, depot, and statistics

Usage:
  main.js [--host 127.0.0.1] [--port ${SUBSYSTEM_PORTS.finance}]
  main.js sign-in [address]

The command sign-in prints a link that signs a browser in for 10 minutes.
The default address is ${DEFAULT_ADDRESS}.

Options:
  --host      Address to bind. Default: 127.0.0.1, or FINANCE_HOST
  --port      Port to listen on. Default: ${SUBSYSTEM_PORTS.finance}, or PORT
  -h, --help  Show this help

Environment:
  ${DATA_DIR_VARIABLE}
    The data folder when Finanzen runs alone. Default: finance in $XDG_DATA_HOME
    or in ~/.local/share.
  ${SUBSYSTEM_DIR_VARIABLE}
    The data folder in the pod of OrgMe. Finanzen then listens on
    127.0.0.1:${SUBSYSTEM_PORTS.finance}, and every request needs the token.
  ${TOKEN_FILE_VARIABLE}
    The token file in the pod. Default: ${TOKEN_FILE_NAME} in the data folder.`;

function ownFolder(env: NodeJS.ProcessEnv): string {
  const dataHome = env.XDG_DATA_HOME || path.join(os.homedir(), ".local", "share");
  return env[DATA_DIR_VARIABLE] || path.join(dataHome, "finance");
}

function readPort(text: string): number {
  const port = Number(text);
  if (!Number.isInteger(port) || port < 0 || port > 65535)
    throw new StartError(`Invalid port: ${text}`);
  return port;
}

function readCommand(help: boolean, name: string | undefined): StartOptions["command"] {
  if (help) return "help";
  if (name === undefined) return "serve";
  if (name === "sign-in") return name;
  throw new StartError(`Unknown command: ${name}`);
}

export function startOptions(args: string[], env: NodeJS.ProcessEnv): StartOptions {
  const { values, positionals } = parseArgs({
    args,
    allowPositionals: true,
    options: {
      host: { type: "string", default: env.FINANCE_HOST || "127.0.0.1" },
      port: { type: "string", default: env.PORT || String(SUBSYSTEM_PORTS.finance) },
      help: { type: "boolean", short: "h", default: false },
    },
  });
  const inPod = Boolean(env[SUBSYSTEM_DIR_VARIABLE]);
  // OrgMe sets both. With the token alone, /health and the page would be open.
  if (env[TOKEN_FILE_VARIABLE] && !inPod)
    throw new StartError(`${TOKEN_FILE_VARIABLE} needs ${SUBSYSTEM_DIR_VARIABLE}`);
  const folder = path.resolve(env[SUBSYSTEM_DIR_VARIABLE] || ownFolder(env));
  return {
    command: readCommand(values.help, positionals[0]),
    host: inPod ? "127.0.0.1" : values.host,
    port: inPod ? SUBSYSTEM_PORTS.finance : readPort(values.port),
    folder,
    inPod,
    tokenFile: path.resolve(env[TOKEN_FILE_VARIABLE] || path.join(folder, TOKEN_FILE_NAME)),
    certPath: path.join(folder, TLS_CERT_FILE),
    keyPath: path.join(folder, TLS_KEY_FILE),
    address: positionals[1] ?? DEFAULT_ADDRESS,
  };
}
