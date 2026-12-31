import { Router } from "express";
import type { Request, Response } from "express";
import {
  listTxMonths,
  readTxMonth,
  deleteTxMonth,
  createTxInMonth,
  patchTxInMonth,
  deleteTxFromMonth,
} from "./tx.ts";
import { readMetaMonth, patchMetaForTx, deleteMetaForTx, withManualCatSource } from "./meta.ts";
import { MONTH_RE, validateNewTx, validateTxPatch } from "./txValidate.ts";
import type {
  CatSource,
  CreateTxResponse,
  PatchTxResponse,
  TxMeta,
} from "../../shared/kernel/types.ts";

export const txRouter = Router();

/**
 * Every write route in this file is reached from a `useMutation`, so the
 * global `MutationCache.onError` puts this text in front of the user. German
 * per ADR-0004 decision 4, and it names the format instead of "ungültig".
 */
const MONTH_ERROR = "Monat muss das Format YYYY-MM haben (z. B. 2026-09)";

const CAT_SOURCES: readonly CatSource[] = ["auto", "rule", "manual"];

/** `true` when `catSource` is absent or one of `CatSource`. */
function isAcceptableCatSource(catSource: unknown): boolean {
  return catSource === undefined || CAT_SOURCES.includes(catSource as CatSource);
}

const CAT_SOURCE_ERROR = "catSource muss auto, rule oder manual sein";

txRouter.get("/", (_req: Request, res: Response) => {
  res.json({ months: listTxMonths() });
});

txRouter.get("/:month", (req: Request, res: Response) => {
  const month = String(req.params.month);
  if (!MONTH_RE.test(month)) return void res.status(400).json({ error: MONTH_ERROR });
  res.json(readTxMonth(month));
});

// There is no whole-month `PUT`: the import, its only caller, commits on the
// server (`POST /api/import/commit`, ADR-0017 decision 2). A client that
// replaces a whole month loses every edit made since it read it.

txRouter.delete("/:month", (req: Request, res: Response) => {
  const month = String(req.params.month);
  if (!MONTH_RE.test(month)) return void res.status(400).json({ error: MONTH_ERROR });
  deleteTxMonth(month);
  res.json({ ok: true });
});

// ── Meta sidecar routes (ADR-0013) ────────────────────────────────────────────

// GET /api/tx/:month/meta → TxMeta[]
txRouter.get("/:month/meta", (req: Request, res: Response) => {
  const month = String(req.params.month);
  if (!MONTH_RE.test(month)) return void res.status(400).json({ error: MONTH_ERROR });
  res.json(readMetaMonth(month));
});

// PATCH /api/tx/:month/meta/:txId → upsert single TxMeta; body: Partial<TxMeta>
// A `catOverride` without a `catSource` is the owner's pick — this is the
// single-row edit path the booking form and the recategorise dialog use — so
// it is stored as `"manual"`, which no keyword edit recomputes
// (ORGME-CAT-PROVENANCE).
txRouter.patch("/:month/meta/:txId", (req: Request, res: Response) => {
  const month = String(req.params.month);
  const txId = String(req.params.txId);
  if (!MONTH_RE.test(month)) return void res.status(400).json({ error: MONTH_ERROR });
  const patch = req.body as Partial<Omit<TxMeta, "txId">> | undefined;
  if (!patch || typeof patch !== "object" || Array.isArray(patch))
    return void res.status(400).json({ error: "Objekt als Body erwartet" });
  if (!isAcceptableCatSource(patch.catSource))
    return void res.status(400).json({ error: CAT_SOURCE_ERROR });
  res.json(patchMetaForTx(month, txId, withManualCatSource(patch)));
});

// DELETE /api/tx/:month/meta/:txId → 204
txRouter.delete("/:month/meta/:txId", (req: Request, res: Response) => {
  const month = String(req.params.month);
  const txId = String(req.params.txId);
  if (!MONTH_RE.test(month)) return void res.status(400).json({ error: MONTH_ERROR });
  deleteMetaForTx(month, txId);
  res.status(204).end();
});

// ── Per-record transaction routes (ADR-0017) ─────────────────────────────────
//
// Registered after the meta block so the three-segment sidecar paths keep
// their own handlers. Each handler does one read-modify-write inside a single
// synchronous turn of the event loop (see `tx.ts`), so two clients editing the
// same month cannot lose each other's rows the way whole-month `PUT` did.

/** Reject `meta` as a `:txId`, which would otherwise shadow the sidecar paths. */
function rejectMetaSegment(txId: string, res: Response): boolean {
  if (txId !== "meta") return false;
  res.status(400).json({ error: 'txId darf nicht "meta" sein' });
  return true;
}

// POST /api/tx/:month → create one Transaction; 201 → the created row
txRouter.post("/:month", (req: Request, res: Response) => {
  const month = String(req.params.month);
  if (!MONTH_RE.test(month)) return void res.status(400).json({ error: MONTH_ERROR });

  const parsed = validateNewTx(req.body, month);
  if (!parsed.ok) return void res.status(400).json({ error: parsed.error });

  const created = createTxInMonth(month, parsed.value);
  if (created === "conflict")
    return void res.status(409).json({
      error: `txId "${parsed.value.txId}" existiert bereits in ${month}`,
    });

  const body: CreateTxResponse = created;
  res.status(201).json(body);
});

// PATCH /api/tx/:month/:txId → partial update; 200 → the merged row
txRouter.patch("/:month/:txId", (req: Request, res: Response) => {
  const month = String(req.params.month);
  const txId = String(req.params.txId);
  if (!MONTH_RE.test(month)) return void res.status(400).json({ error: MONTH_ERROR });
  if (rejectMetaSegment(txId, res)) return;

  const parsed = validateTxPatch(req.body, month, txId);
  if (!parsed.ok) return void res.status(400).json({ error: parsed.error });

  const updated = patchTxInMonth(month, txId, parsed.value);
  if (!updated)
    return void res.status(404).json({ error: `Buchung "${txId}" in ${month} nicht gefunden` });

  const body: PatchTxResponse = updated;
  res.json(body);
});

// DELETE /api/tx/:month/:txId → 204; cascades the meta sidecar entry
txRouter.delete("/:month/:txId", (req: Request, res: Response) => {
  const month = String(req.params.month);
  const txId = String(req.params.txId);
  if (!MONTH_RE.test(month)) return void res.status(400).json({ error: MONTH_ERROR });
  if (rejectMetaSegment(txId, res)) return;

  if (!deleteTxFromMonth(month, txId))
    return void res.status(404).json({ error: `Buchung "${txId}" in ${month} nicht gefunden` });

  res.status(204).end();
});
