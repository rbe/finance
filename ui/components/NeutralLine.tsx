import { fmtCents } from "../../shared/kernel/format.ts";
import { useTexts, type Language } from "../language.ts";

const de = { neutral: "Umbuchungen, nicht mitgezählt" };
const TEXTS: Record<Language, typeof de> = {
  de,
  en: { neutral: "Transfers, not counted" },
};

/**
 * The money of the neutral categories (ADR-0019): moved between the owner's own
 * accounts, or loans. The totals beside this line leave it out.
 */
export function NeutralLine({ inCents, outCents }: { inCents: number; outCents: number }) {
  const t = useTexts(TEXTS);
  const amounts = [inCents, outCents].filter((cents) => cents !== 0);
  if (amounts.length === 0) return null;
  return (
    <p className="fin-hint">
      {t.neutral}: {amounts.map((cents) => fmtCents(cents, true)).join(" · ")}
    </p>
  );
}
