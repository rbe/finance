import { Badge, Btn, Card } from "@rbe/orgme-ui";
import { CreditCard } from "lucide-react";
import { fmtCents, fmtDate } from "../../shared/kernel/format.ts";
import type { Category, Transaction } from "../../shared/kernel/types.ts";
import { useTexts } from "../language.ts";
import { usePaymentMethodName } from "../lib/paymentMethods.ts";
import { TEXTS } from "./Import.texts.ts";
import { suggestedCategory, type ImportSelection } from "./ImportSelection.ts";
import type { ImportBatch } from "./ImportFiles.ts";

const PREVIEW_ROWS = 10;

/** Stored rows that the new export lists as cancelled. A ticked row is deleted. */
function CancelledRows({
  batch,
  kept,
  toggleKept,
}: { batch: ImportBatch } & Pick<ImportSelection, "kept" | "toggleKept">) {
  const t = useTexts(TEXTS);
  if (batch.cancelled.length === 0) return null;
  return (
    <fieldset className="fin-import-cancelled">
      <legend>{t.cancelledTitle}</legend>
      <p className="fin-hint">{t.cancelledHint}</p>
      {batch.cancelled.map((row) => (
        <label key={row.txId}>
          <input
            type="checkbox"
            checked={!kept.has(row.txId)}
            onChange={() => toggleKept(row.txId)}
          />
          <span className="fin-num">{fmtDate(row.date)}</span>
          <span className="fin-import-desc">{row.desc}</span>
          <span className="fin-num">{fmtCents(row.amountCents, true)}</span>
        </label>
      ))}
    </fieldset>
  );
}

interface PreviewRowProps {
  row: Transaction;
  cats: Category[];
  category: string;
  onCategory: (cat: string) => void;
}

function PreviewRow({ row, cats, category, onCategory }: PreviewRowProps) {
  const t = useTexts(TEXTS);
  const methodName = usePaymentMethodName();
  return (
    <li className="fin-import-row">
      <span className="fin-num">{fmtDate(row.date)}</span>
      <div className="fin-import-desc">
        <div>{row.desc}</div>
        {row._payMethod && <div className="fin-hint">{methodName(row._payMethod)}</div>}
        {row._mndtId && (
          <Badge tone="warn" title={row._mndtId}>
            <CreditCard size={10} aria-hidden="true" /> {t.directDebit}
          </Badge>
        )}
      </div>
      <select
        className="fin-import-category"
        value={category}
        aria-label={t.categoryFor(row.desc)}
        onChange={(event) => onCategory(event.target.value)}
      >
        {cats.map((cat) => (
          <option key={cat.id} value={cat.id}>
            {cat.label}
          </option>
        ))}
      </select>
      <span className={`fin-num fin-import-amount ${row.amountCents > 0 ? "fin-ok" : "fin-bad"}`}>
        {fmtCents(row.amountCents, true)}
      </span>
    </li>
  );
}

interface ImportPreviewProps {
  batch: ImportBatch;
  cats: Category[];
  selection: ImportSelection;
  pending: boolean;
  onImport: () => void;
}

export function ImportPreview({ batch, cats, selection, pending, onImport }: ImportPreviewProps) {
  const t = useTexts(TEXTS);
  const more = batch.rows.length - PREVIEW_ROWS;
  return (
    <Card>
      <div className="fin-toolbar fin-import-toolbar">
        <span>{t.count(batch.rows.length)}</span>
        <Btn onClick={onImport} disabled={pending}>
          {t.importAll}
        </Btn>
        {pending && <span role="status">{t.importing}</span>}
      </div>
      <CancelledRows batch={batch} kept={selection.kept} toggleKept={selection.toggleKept} />
      <ul className="fin-rows">
        {batch.rows.slice(0, PREVIEW_ROWS).map((row) => (
          <PreviewRow
            key={row.txId}
            row={row}
            cats={cats}
            category={selection.chosen[row.txId] ?? suggestedCategory(batch, row.txId)}
            onCategory={(cat) => selection.choose(row.txId, cat)}
          />
        ))}
      </ul>
      {more > 0 && <p className="fin-hint">{t.more(more)}</p>}
    </Card>
  );
}
