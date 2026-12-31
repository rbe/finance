import path from "node:path";
import { version } from "../package.json" with { type: "json" };
import { signInLink } from "./access/signInLink.ts";
import { HELP, type StartOptions, startOptions } from "./options.ts";
import { pageFiles } from "./pageFiles.ts";
import { start } from "./start.ts";

// The entry of the image. The build puts it into one file, server/main.js,
// beside the built page.

function printSignInLink({ tokenFile, address }: StartOptions): void {
  const link = signInLink(tokenFile, address, Date.now());
  console.log(`Sign in to Finanzen with this link. It is valid for 10 minutes:\n${link}`);
}

async function serve(options: StartOptions): Promise<void> {
  const page = pageFiles(path.resolve(import.meta.dirname, "../page"));
  await start(options, page, version, console.log);
  for (const signal of ["SIGINT", "SIGTERM"]) process.once(signal, () => process.exit(0));
}

async function main(): Promise<void> {
  const options = startOptions(process.argv.slice(2), process.env);
  if (options.command === "help") console.log(HELP);
  else if (options.command === "sign-in") printSignInLink(options);
  else await serve(options);
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
