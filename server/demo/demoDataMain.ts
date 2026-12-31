/**
 * Writes the demo data for `make demo-data`: `node demoDataMain.ts <folder>`.
 * A folder that is not a demo folder ends with status 1 and stays unchanged.
 */

import path from "node:path";
import { localDateKey } from "../../shared/kernel/dateKey.ts";
import { writeDemoData } from "./demoFinance.ts";
import { NotADemoFolderError } from "./demoFolder.ts";

const dir = process.argv[2];
if (!dir) {
  console.error("demo-data: the folder is missing.");
  process.exit(2);
}
try {
  writeDemoData(path.resolve(dir), localDateKey());
  console.log(
    "demo-data: finance has twelve months of bookings, a depot, and bank files to import.",
  );
} catch (e) {
  if (!(e instanceof NotADemoFolderError)) throw e;
  console.error(`demo-data: ${e.message}`);
  process.exit(1);
}
