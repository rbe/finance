import { useState } from "react";
import { useLedgerApi } from "../lib/ledgerApi.ts";
import { isImportable, readFiles, type FileFailure, type ImportBatch } from "./ImportFiles.ts";

const hasRows = (batch: ImportBatch) => batch.rows.length > 0 || batch.cancelled.length > 0;

/** The category that the parser suggests for a row. */
export function suggestedCategory(batch: ImportBatch, txId: string): string {
  return batch.suggested[txId]?.catOverride ?? "other";
}

/** The chosen files and what the owner changed in their preview. */
export function useImportSelection() {
  const api = useLedgerApi();
  const [batch, setBatch] = useState<ImportBatch | null>(null);
  const [nothing, setNothing] = useState<ImportBatch | null>(null);
  const [failures, setFailures] = useState<FileFailure[]>([]);
  const [unsupported, setUnsupported] = useState<string[]>([]);
  const [reading, setReading] = useState(0);
  const [chosen, setChosen] = useState<Record<string, string>>({});
  const [kept, setKept] = useState<ReadonlySet<string>>(new Set());

  async function addFiles(list: FileList) {
    setFailures([]);
    const all = [...list];
    setUnsupported(all.filter((file) => !isImportable(file)).map(({ name }) => name));
    const files = all.filter(isImportable);
    if (files.length === 0) return;
    setReading((count) => count + 1);
    const read = await readFiles(api, files).finally(() => setReading((count) => count - 1));
    setFailures(read.failures);
    if (!read.batch) return;
    if (!hasRows(read.batch)) {
      setNothing(read.batch);
      return;
    }
    setNothing(null);
    setChosen({});
    setKept(new Set());
    setBatch(read.batch);
  }

  function toggleKept(txId: string) {
    setKept((before) => {
      const next = new Set(before);
      if (!next.delete(txId)) next.add(txId);
      return next;
    });
  }

  return {
    batch,
    nothing: batch ? null : nothing,
    failures,
    unsupported,
    reading: reading > 0,
    chosen,
    kept,
    addFiles,
    toggleKept,
    choose: (txId: string, cat: string) => setChosen((before) => ({ ...before, [txId]: cat })),
    clear: () => setBatch(null),
  };
}

export type ImportSelection = ReturnType<typeof useImportSelection>;
