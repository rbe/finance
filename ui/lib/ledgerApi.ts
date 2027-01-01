import { createContext, useContext } from "react";
import type { QueryClient } from "@tanstack/react-query";
import type {
  Category,
  CreateTxRequest,
  CreateTxResponse,
  DashboardStats,
  ImportCommitRequest,
  ImportCommitResponse,
  JahresansichtStats,
  KategorieStats,
  MonthKey,
  ParseMeta,
  RecurringRule,
  RecurringStats,
  Transaction,
  TransactionsStats,
  TxMeta,
} from "../../shared/kernel/types.ts";
import type { CatRule } from "../../shared/ledger/categorize.ts";
import type {
  DepotPositionsUploadResponse,
  DepotPriceRequest,
  DepotPriceResponse,
  DepotStats,
  DepotWatchlistUploadResponse,
  DepotWhatIf,
} from "../../shared/ledger/depot.ts";
import { request, sendJson, storeJson } from "./http.ts";

// The API of the server, below the `apiBase` that the shell passes (rule 9 of
// rbe/orgme-contract). The server computes every aggregate (ADR-0001). This
// file only moves the answers.

/** Build a query string, omitting empty/undefined values. */
function qs(params: Record<string, string | number | null | undefined>): string {
  const clean = Object.entries(params).filter(
    ([, v]) => v !== undefined && v !== null && v !== "",
  ) as [string, string][];
  const s = new URLSearchParams(clean.map(([k, v]) => [k, String(v)])).toString();
  return s ? `?${s}` : "";
}

/** The query of `GET /api/stats/depot/what-if`: German decimals as typed. */
export interface DepotWhatIfQuery {
  isin: string;
  side: "buy" | "sell";
  qty: string;
  price: string;
  fee: string;
}

export interface TransactionFilters {
  month: MonthKey | null;
  type: "all" | "income" | "expense";
  cat: string;
  q: string;
}

export interface ImportParseResult {
  transactions: Transaction[];
  metas: TxMeta[];
  meta: ParseMeta;
}

/** One value of the key-value store: a JSON text. */
function document<T>(url: string) {
  return {
    get: async (): Promise<T[]> => {
      const stored = await request<{ value: string } | null>(url);
      return stored?.value ? (JSON.parse(stored.value) as T[]) : [];
    },
    set: async (list: T[]): Promise<T[]> => {
      await storeJson(url, "PUT", { value: JSON.stringify(list) });
      return list;
    },
  };
}

export function createLedgerApi(apiBase: string) {
  const api = `${apiBase}/api`;
  const get = <T>(path: string) => request<T>(`${api}${path}`);
  const send = <T>(method: string, path: string, body?: unknown) =>
    sendJson<T>(`${api}${path}`, method, body);
  const store = <T>(method: string, path: string, body: unknown) =>
    storeJson<T>(`${api}${path}`, method, body);
  /** A CSV export of the bank as its raw bytes. The server decodes and parses it. */
  const putCsv = <T>(path: string, bytes: ArrayBuffer) =>
    request<T>(`${api}${path}`, {
      method: "PUT",
      headers: { "Content-Type": "text/csv" },
      body: bytes,
    });

  return {
    cats: document<Category>(`${api}/kv/fdv2_cats`),
    catRules: document<CatRule>(`${api}/kv/fdv2_cat_rules`),

    /** The months with bookings, newest first. */
    txMonths: async (): Promise<MonthKey[]> => {
      const { months } = await get<{ months: MonthKey[] }>("/tx");
      return months.sort().reverse();
    },

    tx: {
      create: (month: MonthKey, tx: CreateTxRequest) =>
        send<CreateTxResponse>("POST", `/tx/${month}`, tx),
      /** Deletes one booking. The server deletes its meta entry too (ADR-0017 decision 6). */
      delete: (month: MonthKey, txId: string) =>
        send<void>("DELETE", `/tx/${month}/${encodeURIComponent(txId)}`),
      patchMeta: (month: MonthKey, txId: string, patch: Partial<Omit<TxMeta, "txId">>) =>
        store<TxMeta>("PATCH", `/tx/${month}/meta/${encodeURIComponent(txId)}`, patch),
    },

    stats: {
      dashboard: (month: MonthKey | null) =>
        get<DashboardStats>(`/stats/dashboard${qs({ month })}`),
      transactions: (f: TransactionFilters) =>
        get<TransactionsStats>(
          `/stats/transactions${qs({
            month: f.month,
            type: f.type === "all" ? null : f.type,
            cat: f.cat === "all" ? null : f.cat,
            q: f.q.trim(),
          })}`,
        ),
      kategorie: (catId: string, month: MonthKey | null) =>
        get<KategorieStats>(`/stats/kategorie${qs({ cat: catId, month })}`),
      jahresansicht: (year: number) =>
        get<JahresansichtStats>(`/stats/jahresansicht${qs({ year })}`),
      recurring: (q: string) => get<RecurringStats>(`/stats/recurring${qs({ q: q.trim() })}`),
      depot: () => get<DepotStats>("/stats/depot"),
      /** Was-wäre-wenn for a held position. The numbers go as typed. */
      depotWhatIf: (q: DepotWhatIfQuery) => get<DepotWhatIf>(`/stats/depot/what-if${qs({ ...q })}`),
    },

    // Depot (ADR-0023)
    depot: {
      uploadPositions: (bytes: ArrayBuffer) =>
        putCsv<DepotPositionsUploadResponse>("/depot/positions", bytes),
      uploadWatchlist: (bytes: ArrayBuffer) =>
        putCsv<DepotWatchlistUploadResponse>("/depot/watchlist", bytes),
      /** Enter or replace the owner's price for a held or watched security. */
      putPrice: (isin: string, body: DepotPriceRequest) =>
        store<DepotPriceResponse>("PUT", `/depot/prices/${encodeURIComponent(isin)}`, body),
      /** Remove the entered price. The price of the snapshot counts again. */
      deletePrice: (isin: string) =>
        send<void>("DELETE", `/depot/prices/${encodeURIComponent(isin)}`),
    },

    recurring: {
      rules: () => get<RecurringRule[]>("/recurring/rules"),
      ignore: (key: string) => send<{ ok: boolean }>("POST", "/recurring/ignore", { key }),
      recategorize: (key: string, catId: string) =>
        send<{ ok: boolean }>("POST", "/recurring/recategorize", { key, catId }),
      reminder: (key: string, date: string | null) =>
        store<{ ok: boolean }>("POST", "/recurring/reminder", { key, date }),
      ruleFromDetection: (key: string, direction: RecurringRule["direction"] = "expense") =>
        send<RecurringRule>("POST", "/recurring/rules/from-detection", { key, direction }),
      updateRule: (rule: RecurringRule) =>
        store<RecurringRule>("PATCH", `/recurring/rules/${rule.id}`, rule),
      deleteRule: (id: string) => send<void>("DELETE", `/recurring/rules/${id}`),
    },

    /** Re-run keyword categorisation over every stored month. */
    recategorizeAll: () =>
      send<{ updated: number; months: number; kept: number }>("POST", "/recategorize"),

    import: {
      /** Parse one CAMT XML text, or the bytes of the credit-card CSV (ADR-0020). */
      parse: (file: string | ArrayBuffer) =>
        request<ImportParseResult>(`${api}/import/parse`, {
          method: "POST",
          headers: { "Content-Type": typeof file === "string" ? "text/xml" : "text/csv" },
          body: file,
        }),
      /**
       * Store a previewed import. The server skips the rows on disk. `picks` are
       * only the categories that the owner changed in the preview.
       */
      commit: (body: ImportCommitRequest) =>
        send<ImportCommitResponse>("POST", "/import/commit", body),
    },
  };
}

export type LedgerApi = ReturnType<typeof createLedgerApi>;

const LedgerApiContext = createContext<LedgerApi>(createLedgerApi(""));
export const LedgerApiProvider = LedgerApiContext.Provider;

export function useLedgerApi(): LedgerApi {
  return useContext(LedgerApiContext);
}

// ── Query keys ───────────────────────────────────────────────────────────────
//
// Every ledger key starts with "ledger"; every server-computed key continues
// with "stats", so a single `invalidateLedgerData` after a write refreshes all
// aggregates without views knowing about each other.

export const ledgerKeys = {
  all: ["ledger"] as const,
  cats: () => ["ledger", "cats"] as const,
  catRules: () => ["ledger", "catRules"] as const,
  txMonths: () => ["ledger", "txMonths"] as const,
  recurringRules: () => ["ledger", "recurringRules"] as const,
  stats: () => ["ledger", "stats"] as const,
  dashboard: (month: MonthKey | null) => ["ledger", "stats", "dashboard", month] as const,
  transactions: (f: TransactionFilters) => ["ledger", "stats", "transactions", f] as const,
  kategorie: (catId: string, month: MonthKey | null) =>
    ["ledger", "stats", "kategorie", catId, month] as const,
  jahresansicht: (year: number) => ["ledger", "stats", "jahresansicht", year] as const,
  recurring: (q: string) => ["ledger", "stats", "recurring", q] as const,
  depot: () => ["ledger", "stats", "depot"] as const,
  depotWhatIf: (q: DepotWhatIfQuery) => ["ledger", "stats", "depot", "what-if", q] as const,
};

/**
 * Invalidate everything the server derives from transactions, metas and rules.
 * This replaces the old `refreshKey` prop-drill: a mutation in one view
 * refreshes the stats of every other view.
 */
export function invalidateLedgerData(qc: QueryClient): Promise<void> {
  return Promise.all([
    qc.invalidateQueries({ queryKey: ledgerKeys.stats() }),
    qc.invalidateQueries({ queryKey: ledgerKeys.txMonths() }),
  ]).then(() => undefined);
}
