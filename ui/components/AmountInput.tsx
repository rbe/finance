import { useState } from "react";
import { centsToGermanInput, parseGermanAmountToCents } from "../../shared/kernel/money.ts";

interface AmountInputProps {
  id?: string;
  /** Current value in integer cents (ADR-0016). */
  valueCents: number;
  /** Fires on every keystroke; `null` while the field is empty or unparseable. */
  onChangeCents: (cents: number | null) => void;
  placeholder?: string;
  className?: string;
  ariaLabel?: string;
}

/** The text for a value of the page, when the typed text does not already stand for it. */
function textFor(valueCents: number, typed: string): string {
  // Text that is no amount yet, such as "-" or "12,", counts as 0, as every
  // page stores it. So the field does not change under the cursor.
  if ((parseGermanAmountToCents(typed) ?? 0) === valueCents) return typed;
  return valueCents === 0 ? "" : centsToGermanInput(valueCents);
}

/**
 * A field for an amount in the German form, over integer cents (ADR-0016). It
 * is a text field, because a number field drops half-typed input. The field
 * owns the typed text and writes it again only when the page has another value.
 */
export function AmountInput({
  id,
  valueCents,
  onChangeCents,
  placeholder = "0,00",
  className = "fin-amount",
  ariaLabel,
}: AmountInputProps) {
  const [raw, setRaw] = useState(() => textFor(valueCents, ""));
  const text = textFor(valueCents, raw);

  return (
    <input
      id={id}
      type="text"
      inputMode="decimal"
      placeholder={placeholder}
      aria-label={ariaLabel}
      value={text}
      onChange={(e) => {
        const next = e.target.value;
        setRaw(next);
        onChangeCents(parseGermanAmountToCents(next));
      }}
      className={className}
    />
  );
}
