import path from "path";

let ledgerDataRoot: string | null = null;

/** Call once at startup after settings resolve the data directory. */
export function setLedgerDataRoot(dir: string): void {
  ledgerDataRoot = path.resolve(dir);
}

export function getLedgerDataRoot(): string {
  if (!ledgerDataRoot) {
    throw new Error("Ledger data directory not initialized (setLedgerDataRoot not called)");
  }
  return ledgerDataRoot;
}
