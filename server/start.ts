import { once } from "node:events";
import https from "node:https";
import type { AddressInfo } from "node:net";
import { ensureAccessToken } from "./access/accessToken.ts";
import { createApp } from "./app.ts";
import { initFinanceKvFromDisk } from "./core/kv.ts";
import { setLedgerDataRoot } from "./core/ledgerDataRoot.ts";
import { keepFolderPrivate } from "./core/ownerOnly.ts";
import { seedDefaults } from "./core/seed.ts";
import { ensureServerCertificate } from "./core/tlsCert.ts";
import { labelCategorySources } from "./ledger/catSource.ts";
import type { StartOptions } from "./options.ts";
import type { ReadPageFile } from "./pageFiles.ts";

function prepareLedger(folder: string): void {
  setLedgerDataRoot(folder);
  initFinanceKvFromDisk();
  keepFolderPrivate(folder);
  seedDefaults();
  // Before the server takes requests: categories written before `catSource`
  // existed are judged against the rules that produced them.
  labelCategorySources();
}

/** Starts the server and prints its version, its address, and its data folder. */
export async function start(
  options: StartOptions,
  page: ReadPageFile,
  version: string,
  log: (line: string) => void,
): Promise<https.Server> {
  ensureAccessToken(options.tokenFile);
  prepareLedger(options.folder);
  const { cert, key } = ensureServerCertificate(options);
  const { tokenFile, inPod, login } = options;
  const app = createApp({ version, tokenFile, inPod, login, page });
  const server = https.createServer({ cert, key }, app).listen(options.port, options.host);
  await once(server, "listening");
  const { port } = server.address() as AddressInfo;
  log(`finance ${version} at https://${options.host}:${port}, data in ${options.folder}`);
  return server;
}
