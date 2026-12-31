import type { AddressInfo } from "node:net";
import { onTestFinished } from "vitest";
import { startOptions } from "../options.ts";
import type { ReadPageFile } from "../pageFiles.ts";
import { start } from "../start.ts";

export const PAGE_TEXT = "<p>page</p>";

const page: ReadPageFile = (pathname) =>
  pathname === "/index.html" ? { type: "text/html", content: Buffer.from(PAGE_TEXT) } : null;

/** Starts the real server on a free port. It stops after the test. */
export async function runningServer(env: NodeJS.ProcessEnv) {
  const log: string[] = [];
  // The pod has a fixed port. The test takes a free one.
  const options = { ...startOptions([], env), port: 0 };
  const server = await start(options, page, "1.2.3", (line) => log.push(line));
  onTestFinished(() => {
    server.close();
    server.closeAllConnections();
  });
  const { port } = server.address() as AddressInfo;
  return { base: `https://127.0.0.1:${port}`, log, options };
}
