import { z } from "zod";
import { MONTH_KEY_RE } from "../../shared/kernel/dateKey.ts";
import type { TxMeta } from "../../shared/kernel/types.ts";

// The file of the month keeps what arrives here, so a field with another type
// would stay there and break the statistics.
const metaPatch = z
  .object({
    catOverride: z.string().max(100),
    catSource: z.enum(["auto", "rule", "manual"], {
      message: "catSource muss auto, rule oder manual sein",
    }),
    seriesId: z.string().max(200),
    logicalMonth: z.string().regex(MONTH_KEY_RE),
    hiddenFromStats: z.boolean(),
    hiddenReason: z.enum(["deduplicated", "manual"]),
    notes: z.string().max(5000),
  })
  .partial();

type MetaPatch = Partial<Omit<TxMeta, "txId">>;

/** The fields to change, or what is wrong with them. A key that is no field is left out. */
export function readMetaPatch(body: unknown): { patch: MetaPatch } | { error: string } {
  if (typeof body !== "object" || body === null || Array.isArray(body))
    return { error: "Objekt als Body erwartet" };
  const read = metaPatch.safeParse(body);
  if (read.success) return { patch: read.data as MetaPatch };
  const [issue] = read.error.issues;
  if (issue?.path[0] === "catSource") return { error: issue.message };
  return { error: `Ungültiger Wert im Feld ${String(issue?.path[0])}` };
}
