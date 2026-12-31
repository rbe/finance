/**
 * The demo folder: the only place where the demo data may be written.
 *
 * The folder carries a marker file. A folder that has files but no marker
 * belongs to somebody else and is refused, so a wrong `DEMO_DIR` cannot
 * delete the data of the owner. OrgMe and its subsystems read and write the
 * same marker, and each one empties only its own parts.
 */

import fs from "node:fs";
import path from "node:path";

export const DEMO_MARKER_FILE = ".demo-data";

/** The two parts of the demo folder that belong to Finanzen. */
export interface DemoFolders {
  /** The data folder of Finanzen, inside the demo data root of OrgMe. */
  dataFolder: string;
  /** Files to import by hand. */
  toImport: string;
}

export class NotADemoFolderError extends Error {}

function assertDemoFolder(dir: string): void {
  if (!fs.existsSync(dir) || fs.readdirSync(dir).length === 0) return;
  if (!fs.existsSync(path.join(dir, DEMO_MARKER_FILE)))
    throw new NotADemoFolderError(
      `${dir} has files and no ${DEMO_MARKER_FILE}. It stays unchanged.`,
    );
}

function emptied(folder: string): string {
  fs.rmSync(folder, { recursive: true, force: true });
  fs.mkdirSync(folder, { recursive: true });
  return folder;
}

/** Marks `dir` as the demo folder and empties the two parts of Finanzen. */
export function prepareDemoFolders(dir: string): DemoFolders {
  assertDemoFolder(dir);
  fs.mkdirSync(dir, { recursive: true });
  const marker = path.join(dir, DEMO_MARKER_FILE);
  if (!fs.existsSync(marker)) fs.writeFileSync(marker, "");
  return {
    dataFolder: emptied(path.join(dir, "orgme", "finance")),
    toImport: emptied(path.join(dir, "to-import", "finance")),
  };
}
