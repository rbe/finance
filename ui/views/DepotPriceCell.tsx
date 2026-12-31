import { Pencil } from "lucide-react";
import { fmtPriceE4, type PriceE4 } from "../../shared/ledger/depot.ts";
import { useTexts } from "../language.ts";
import { TEXTS, type PriceOrigin } from "./Depot.texts.ts";

interface DepotPriceCellProps {
  name: string;
  priceE4: PriceE4;
  priceDate: string;
  origin: PriceOrigin;
  editing: boolean;
  /** Without it the price cannot be entered in this row. */
  onEdit?: (button: HTMLButtonElement) => void;
}

/** The price of a row, its source and day, and the control that enters another. */
export function DepotPriceCell(p: DepotPriceCellProps) {
  const t = useTexts(TEXTS);
  return (
    <td className="num">
      <span className="fin-inline">
        {fmtPriceE4(p.priceE4)}
        {p.onEdit && (
          <button
            type="button"
            className="ui-btn ui-btn--ghost ui-btn--sm"
            aria-label={t.enterPrice(p.name)}
            aria-expanded={p.editing}
            onClick={(e) => p.onEdit?.(e.currentTarget)}
          >
            <Pencil size={13} strokeWidth={1.75} aria-hidden="true" />
          </button>
        )}
      </span>
      <span className="fin-depot-sub">{t.priceSource(p.origin, p.priceDate)}</span>
    </td>
  );
}
