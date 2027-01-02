/**
 * The category every fallback relies on ("Sonstiges"): `autoCategory` returns
 * it when no rule matches, and a row whose category no longer exists is shown
 * under it. It must not be deleted (ORGME-DELETED-CATEGORY).
 */
export const FALLBACK_CAT_ID = "other";

/**
 * The category to show for a row: its own, or the fallback category when its
 * own was deleted. Before ORGME-DELETED-CATEGORY the views used
 * `cats.at(-1)`, the newest category, which made such rows look categorised.
 * `undefined` only when `cats` is empty.
 */
export function categoryFor<C extends { id: string }>(
  cats: readonly C[],
  catId: string | undefined,
): C | undefined {
  return (
    cats.find((c) => c.id === catId) ?? cats.find((c) => c.id === FALLBACK_CAT_ID) ?? cats.at(-1)
  );
}

export interface CatRule {
  cat: string;
  kw: string[];
}

/**
 * Fold a haystack or a keyword into one comparable form.
 *
 * - **NFC first:** a decomposed `"Müller"` and a composed `"Müller"` are
 *   the same payee; only the bank's encoding differs. Without this, a rule
 *   typed in one form never matches an export written in the other.
 * - **Lowercase:** the haystack was already lowercased but keywords were not,
 *   so a capitalised keyword (`"REWE"`) could never match anything.
 * - **Whitespace collapsed:** German bank exports pad and double-space freely,
 *   and the `desc + remittance + addl` join itself leaves a double space
 *   whenever the middle field is empty.
 */
function fold(s: string): string {
  return String(s ?? "")
    .normalize("NFC")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * The other side's IBAN: the creditor's on a debit, the debtor's on a credit.
 * Empty when the bank sent none (card payments often carry none).
 */
export function counterpartyIban(tx: {
  amountCents: number;
  _cdtrIban?: string;
  _dbtrIban?: string;
}): string {
  return (tx.amountCents < 0 ? tx._cdtrIban : tx._dbtrIban) ?? "";
}

const compact = (s: string) => s.replace(/\s+/g, "");

/**
 * The first rule with a keyword found in the booking, else `FALLBACK_CAT_ID`.
 *
 * A keyword is looked for in the description, remittance and booking text.
 * A keyword of at least five characters that contains a digit is also looked
 * for in the counterparty IBAN, with spaces ignored on both sides, so the
 * owner can key a category on their own accounts (ADR-0019) and type the IBAN
 * the way the bank prints it. The digit keeps word keywords off IBANs.
 */
export function autoCategory(
  desc: string,
  remittance = "",
  addl = "",
  rules: CatRule[],
  iban = "",
): string {
  const hay = fold(`${desc ?? ""} ${remittance ?? ""} ${addl ?? ""}`);
  const ibanHay = compact(fold(iban));
  for (const { cat, kw } of rules) {
    for (const raw of kw ?? []) {
      const k = fold(raw);
      // An empty keyword must never match: `"anything".includes("")` is true,
      // so a single stray comma in a hand-edited `fdv2_cat_rules` (or in the
      // `PUT /api/kv/fdv2_cat_rules` body, which accepts any string) would make
      // that rule capture the entire ledger, silently.
      if (!k) continue;
      if (hay.includes(k)) return cat;
      const ck = compact(k);
      if (ibanHay && ck.length >= 5 && /\d/.test(ck) && ibanHay.includes(ck)) return cat;
    }
  }
  return FALLBACK_CAT_ID;
}

/** The category that the keyword rules give a booking (`catSource: "auto"`). */
export function keywordCategory(
  tx: {
    desc: string;
    amountCents: number;
    _remit?: string;
    _addl?: string;
    _cdtrIban?: string;
    _dbtrIban?: string;
  },
  rules: CatRule[],
): string {
  return autoCategory(tx.desc, tx._remit, tx._addl, rules, counterpartyIban(tx));
}
