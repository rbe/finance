import type {
  CancelledStoredTx,
  ParseMeta,
  Transaction,
  TxMeta,
} from "../../shared/kernel/types.ts";
import type { ImportParseResult, LedgerApi } from "../lib/ledgerApi.ts";

/** Rows that the parser left out of the files. */
export interface Skipped {
  noDate: number;
  pending: number;
}

/** What the chosen files bring. Each booking is listed once. */
export interface ImportBatch {
  rows: Transaction[];
  /** The parser's sidecar of each row, to know which categories the owner changed. */
  suggested: Record<string, TxMeta>;
  cancelled: CancelledStoredTx[];
  /** The bank, IBAN, and balances of the last file. */
  meta: ParseMeta;
  fileCount: number;
  skipped: Skipped;
}

export interface FileFailure {
  filename: string;
  error: unknown;
}

export interface FilesRead {
  failures: FileFailure[];
  /** `null` when no file was read. */
  batch: ImportBatch | null;
}

type FileResult = ({ ok: true } & ImportParseResult) | ({ ok: false } & FileFailure);

const isCsv = (file: File) => file.name.toLowerCase().endsWith(".csv");

/** CAMT XML, and the CSV exports of the credit card and the depot cash account. */
export function importableFiles(list: FileList): File[] {
  return [...list].filter(
    (file) => file.name.toLowerCase().endsWith(".xml") || file.type.includes("xml") || isCsv(file),
  );
}

async function parseFile(api: LedgerApi, file: File): Promise<FileResult> {
  try {
    // The card export is Windows-1252: its bytes go to the server as they are.
    const body = isCsv(file) ? await file.arrayBuffer() : await file.text();
    return { ok: true, ...(await api.import.parse(body)) };
  } catch (error) {
    return { ok: false, filename: file.name, error };
  }
}

function mergeRows(parsed: ImportParseResult[]) {
  const rows = new Map<string, Transaction>();
  const suggested: Record<string, TxMeta> = {};
  for (const result of parsed) {
    const metas = new Map(result.metas.map((meta) => [meta.txId, meta]));
    for (const row of result.transactions) {
      if (rows.has(row.txId)) continue;
      rows.set(row.txId, row);
      const meta = metas.get(row.txId);
      if (meta) suggested[row.txId] = meta;
    }
  }
  return { rows: [...rows.values()], suggested };
}

/** Dropped rows are counts, so every file adds its own. */
function sumSkipped(parsed: ImportParseResult[]): Skipped {
  return {
    noDate: parsed.reduce((sum, { meta }) => sum + (meta.skippedNoDateCount ?? 0), 0),
    pending: parsed.reduce((sum, { meta }) => sum + (meta.skippedPendingCount ?? 0), 0),
  };
}

function cancelledRows(parsed: ImportParseResult[]): CancelledStoredTx[] {
  const all = parsed.flatMap(({ meta }) => meta.cancelledStored ?? []);
  return [...new Map(all.map((row) => [row.txId, row])).values()];
}

function mergeFiles(parsed: ImportParseResult[]): ImportBatch | null {
  const last = parsed.at(-1);
  if (!last) return null;
  return {
    ...mergeRows(parsed),
    cancelled: cancelledRows(parsed),
    meta: last.meta,
    fileCount: parsed.length,
    skipped: sumSkipped(parsed),
  };
}

export async function readFiles(api: LedgerApi, files: File[]): Promise<FilesRead> {
  const results = await Promise.all(files.map((file) => parseFile(api, file)));
  return {
    failures: results.flatMap((result) => (result.ok ? [] : [result])),
    batch: mergeFiles(results.flatMap((result) => (result.ok ? [result] : []))),
  };
}
