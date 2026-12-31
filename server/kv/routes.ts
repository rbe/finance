import { Router } from "express";
import type { Request, Response } from "express";
import { isValidKvKey, kvGet, kvSet } from "../core/kv.ts";

export const kvRouter = Router();

/**
 * Both routes are user-visible now: `PUT` is how `Einstellungen.tsx` saves
 * categories and keyword rules (a rejected `useMutation`, so the global
 * `MutationCache.onError` prints the body), and the `GET` body lands in
 * `Haushaltsbuch.tsx`'s "Laden fehlgeschlagen: …" alert when the cached
 * `fdv2_cat_rules` read fails. German per ADR-0004 decision 4.
 */
const INVALID_KEY_ERROR =
  "Ungültiger Speicher-Schlüssel — erlaubt sind nur die bekannten fdv2_-Schlüssel";

kvRouter.get("/:key", (req: Request, res: Response) => {
  const key = req.params.key;
  if (!isValidKvKey(key)) {
    return void res.status(400).json({ error: INVALID_KEY_ERROR });
  }
  const v = kvGet(key);
  if (v === undefined) return void res.json(null);
  res.json({ value: v });
});

kvRouter.put("/:key", (req: Request, res: Response) => {
  const key = req.params.key;
  if (!isValidKvKey(key)) {
    return void res.status(400).json({ error: INVALID_KEY_ERROR });
  }
  const { value } = req.body as { value?: unknown };
  if (typeof value !== "string") {
    return void res.status(400).json({ error: "value muss ein String sein" });
  }
  // `kvSet` stores `JSON.parse(value)`. Validating here keeps a non-JSON body
  // a 400 instead of a parse error thrown out of the handler (→ 500).
  try {
    JSON.parse(value);
  } catch {
    return void res.status(400).json({ error: "value muss ein JSON-kodierter String sein" });
  }
  kvSet(key, value);
  res.json({ value });
});
