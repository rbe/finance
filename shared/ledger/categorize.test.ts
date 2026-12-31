// id: ADR-0003
import { describe, expect, it } from "vitest";
import { autoCategory, categoryFor, counterpartyIban, type CatRule } from "./categorize.ts";

/**
 * `autoCategory(desc, remittance, addl, rules) → cat`. Front door for every
 * imported CAMT transaction (server/ledger/camtParser.ts) and for the
 * manual "recategorize" pass (server/ledger/recategorizeRoutes.ts).
 *
 * Rule shape mirrors the seed data in server/core/seed.ts and real German
 * bank-export merchant strings (see ADR-0003).
 */

const RULES: CatRule[] = [
  { cat: "housing", kw: ["miete", "stadtwerke", "vattenfall"] },
  { cat: "food", kw: ["rewe", "edeka", "aldi", "lidl", "döner"] },
  { cat: "transport", kw: ["deutsche bahn", "bvg", "shell"] },
  { cat: "leisure", kw: ["netflix", "spotify"] },
];

describe("autoCategory — table-driven", () => {
  const cases: Array<{
    name: string;
    desc: string;
    remit?: string;
    addl?: string;
    rules: CatRule[];
    expected: string;
  }> = [
    {
      name: "matches a keyword in desc",
      desc: "REWE Markt Berlin",
      rules: RULES,
      expected: "food",
    },
    {
      name: "matches a keyword in remittance when desc has no hit",
      desc: "Kartenzahlung",
      remit: "EC-Zahlung Netflix.com Abo",
      rules: RULES,
      expected: "leisure",
    },
    {
      name: "matches a keyword in addl (_addl) when desc/remit have no hit",
      desc: "Kartenzahlung",
      remit: "",
      addl: "SHELL TANKSTELLE MUENCHEN",
      rules: RULES,
      expected: "transport",
    },
    {
      name: "is case-insensitive",
      desc: "ALDI SÜD FILIALE 123",
      rules: RULES,
      expected: "food",
    },
    {
      name: "no keyword anywhere → documented 'other' fallback",
      desc: "Max Mustermann",
      remit: "Geburtstagsgeschenk",
      rules: RULES,
      expected: "other",
    },
    {
      name: "empty rule list → always 'other'",
      desc: "REWE Markt Berlin",
      rules: [],
      expected: "other",
    },
    {
      name: "missing remit/addl (defaults) do not throw and still match on desc",
      desc: "Stadtwerke München",
      rules: RULES,
      expected: "housing",
    },
    {
      name: "empty desc still matches via remit",
      desc: "",
      remit: "Miete Wohnung März",
      rules: RULES,
      expected: "housing",
    },
    {
      name: "all fields empty → 'other'",
      desc: "",
      remit: "",
      addl: "",
      rules: RULES,
      expected: "other",
    },
  ];

  for (const c of cases) {
    it(c.name, () => {
      expect(autoCategory(c.desc, c.remit, c.addl, c.rules)).toBe(c.expected);
    });
  }
});

describe("autoCategory — first-matching-rule-in-order wins (Einstellungen priority)", () => {
  it("honours rule order: an earlier rule's keyword hit wins over a later rule that also matches", () => {
    // Both "housing" (checked first) and "food" (checked second) have a
    // keyword present in the haystack; the UI advertises list order as
    // priority, so the earlier rule must win regardless of which keyword
    // appears first in the string.
    const rules: CatRule[] = [
      { cat: "housing", kw: ["stadtwerke"] },
      { cat: "food", kw: ["rewe"] },
    ];
    const desc = "REWE Stadtwerke Kombibeleg";
    expect(autoCategory(desc, "", "", rules)).toBe("housing");
  });

  it("reversing rule order flips the winner — proves order is actually honoured, not just field priority", () => {
    const rules: CatRule[] = [
      { cat: "food", kw: ["rewe"] },
      { cat: "housing", kw: ["stadtwerke"] },
    ];
    const desc = "REWE Stadtwerke Kombibeleg";
    expect(autoCategory(desc, "", "", rules)).toBe("food");
  });

  it("a rule with multiple keywords still only needs ONE to match, but the rule's position is what counts", () => {
    const rules: CatRule[] = [
      { cat: "transport", kw: ["bvg", "shell", "deutsche bahn"] },
      { cat: "food", kw: ["shell"] }, // "shell" also happens to be a fuel brand kw elsewhere; unrealistic overlap used only to prove ordering
    ];
    expect(autoCategory("SHELL TANKSTELLE", "", "", rules)).toBe("transport");
  });
});

describe("autoCategory — field precedence (desc + remit + addl are concatenated, not tried in isolation)", () => {
  it("a single rule can match across desc, remit and addl combined into one haystack", () => {
    // The implementation joins `${desc} ${remittance} ${addl}` into ONE
    // lowercase haystack before testing keywords — there is no per-field
    // precedence; a match anywhere in the combined string wins for that rule.
    const rules: CatRule[] = [{ cat: "food", kw: ["döner"] }];
    expect(autoCategory("Kartenzahlung", "", "Döner Imbiss Ecke", rules)).toBe("food");
    expect(autoCategory("Kartenzahlung", "Döner Imbiss Ecke", "", rules)).toBe("food");
  });

  it("rule order still dominates even when the earlier rule's hit is in a later field", () => {
    // "housing" is rule #1 and only matches in `addl`; "food" is rule #2 and
    // matches in `desc`. Because rules are evaluated in order over the WHOLE
    // haystack, rule #1 wins even though its keyword is physically later in
    // the concatenated string.
    const rules: CatRule[] = [
      { cat: "housing", kw: ["miete"] },
      { cat: "food", kw: ["rewe"] },
    ];
    expect(autoCategory("REWE Markt", "", "Miete Nachzahlung", rules)).toBe("housing");
  });
});

describe("autoCategory — substring-inside-longer-word matching (pinned actual behaviour)", () => {
  // The implementation is `hay.includes(k)`, a plain substring test with no
  // word-boundary check. This means a short keyword can accidentally match
  // inside an unrelated longer word. Pinning the ACTUAL behaviour here
  // (matches) rather than the arguably-more-correct word-boundary behaviour
  // (would not match) — flagged below as a genuine finding, not asserted as
  // "wrong" without a fix.
  it("'gas' (housing keyword) matches inside 'Gaststätte' (a restaurant, not a utility)", () => {
    const rules: CatRule[] = [{ cat: "housing", kw: ["gas"] }];
    expect(autoCategory("Gaststätte Zur Linde", "", "", rules)).toBe("housing");
  });

  it("'real' (a discontinued food-retailer keyword) matches inside 'Real Madrid Fanshop'", () => {
    const rules: CatRule[] = [{ cat: "food", kw: ["real"] }];
    expect(autoCategory("Real Madrid Fanshop", "", "", rules)).toBe("food");
  });
});

describe("autoCategory — default parameters", () => {
  it("remittance and addl default to empty strings when omitted entirely", () => {
    expect(
      autoCategory(
        "REWE Markt",
        undefined as unknown as string,
        undefined as unknown as string,
        RULES,
      ),
    ).toBe("food");
  });
});

describe("autoCategory — keyword normalisation (hand-edited fdv2_cat_rules)", () => {
  // `PUT /api/kv/fdv2_cat_rules` accepts any string, and users hand-edit the
  // file on disk. The Einstellungen form trims and lowercases, so none of the
  // shapes below are reachable through the UI — they are exactly the ones that
  // used to arrive silently and wrongly.

  it("an EMPTY keyword no longer swallows the whole ledger", () => {
    // The matcher is `hay.includes(k)` and `"anything".includes("")` is true,
    // so one stray comma in the keyword list made that rule capture every
    // transaction — silently recategorising the entire ledger.
    expect("Miete Wohnung".toLowerCase().includes("")).toBe(true);

    const rules: CatRule[] = [
      { cat: "food", kw: [""] },
      { cat: "housing", kw: ["miete"] },
    ];
    expect(autoCategory("", "Miete Wohnung März", "", rules)).toBe("housing");
    // With nothing else matching, an empty keyword must fall through to the
    // documented 'other', not to the rule that carries it.
    expect(autoCategory("Max Mustermann", "", "", rules)).toBe("other");
  });

  it("a whitespace-only keyword is skipped too", () => {
    const rules: CatRule[] = [
      { cat: "food", kw: ["   "] },
      { cat: "housing", kw: ["miete"] },
    ];
    expect(autoCategory("Miete Wohnung", "", "", rules)).toBe("housing");
  });

  it("an empty keyword does not disable the rule's other keywords", () => {
    const rules: CatRule[] = [{ cat: "food", kw: ["", "rewe"] }];
    expect(autoCategory("REWE Markt", "", "", rules)).toBe("food");
    expect(autoCategory("Stadtwerke", "", "", rules)).toBe("other");
  });

  it("a CAPITALISED keyword matches (the haystack was lowercased, the keyword was not)", () => {
    expect(autoCategory("REWE Markt", "", "", [{ cat: "food", kw: ["REWE"] }])).toBe("food");
    expect(
      autoCategory("Deutsche Bahn Fahrkarte", "", "", [
        { cat: "transport", kw: ["Deutsche Bahn"] },
      ]),
    ).toBe("transport");
  });

  it("a padded keyword matches", () => {
    expect(autoCategory("REWE Markt", "", "", [{ cat: "food", kw: ["  rewe  "] }])).toBe("food");
  });

  it("folds Unicode so a decomposed umlaut in either side still matches", () => {
    const nfc = "D\u00f6ner Imbiss"; // composed o-umlaut
    const nfd = "Do\u0308ner Imbiss"; // o + U+0308 COMBINING DIAERESIS
    expect(nfc).not.toBe(nfd);
    expect(autoCategory(nfd, "", "", [{ cat: "food", kw: ["döner"] }])).toBe("food");
    expect(autoCategory(nfc, "", "", [{ cat: "food", kw: ["döner"] }])).toBe("food");
  });

  it("collapses runs of whitespace in the haystack, including the empty-field join", () => {
    // German exports pad freely, and `desc + " " + remittance + " " + addl`
    // itself leaves a double space whenever the middle field is empty.
    const rules: CatRule[] = [{ cat: "transport", kw: ["deutsche bahn"] }];
    expect(autoCategory("DEUTSCHE   BAHN AG", "", "", rules)).toBe("transport");
    expect(autoCategory("Deutsche", "", "Bahn Fahrkarte", rules)).toBe("transport");
  });
});

describe("categoryFor (ORGME-DELETED-CATEGORY)", () => {
  const cats = [{ id: "food" }, { id: "other" }, { id: "newest" }];

  it("returns the row's own category", () => {
    expect(categoryFor(cats, "food")?.id).toBe("food");
  });

  it("shows a row whose category was deleted under 'other', not the newest category", () => {
    expect(categoryFor(cats, "deleted")?.id).toBe("other");
    expect(categoryFor(cats, undefined)?.id).toBe("other");
  });

  it("is undefined only for an empty list", () => {
    expect(categoryFor([], "food")).toBeUndefined();
  });
});

describe("autoCategory — the counterparty IBAN (ADR-0019)", () => {
  const rules: CatRule[] = [
    { cat: "transfer", kw: ["DE00 5000 0000 0000 0000 11"] },
    { cat: "food", kw: ["rewe"] },
  ];

  it("matches an IBAN keyword typed with spaces against the bank's IBAN", () => {
    expect(
      autoCategory("Max Mustermann", "Sparen", "DAUERAUFTRAG", rules, "DE00500000000000000011"),
    ).toBe("transfer");
  });

  it("matches when the bank prints the IBAN with spaces and the keyword has none", () => {
    const compact: CatRule[] = [{ cat: "transfer", kw: ["DE00500000000000000011"] }];
    expect(autoCategory("Max Mustermann", "", "", compact, "DE00 5000 0000 0000 0000 11")).toBe(
      "transfer",
    );
  });

  it("does not match another account", () => {
    expect(autoCategory("Partei 001", "", "", rules, "DE00500000000000100001")).toBe("other");
  });

  it("keeps word keywords off the IBAN: no digit, no IBAN match", () => {
    const words: CatRule[] = [{ cat: "travel", kw: ["abna"] }];
    expect(autoCategory("Partei 002", "", "", words, "NL91ABNA0417164300")).toBe("other");
  });

  it("ignores short keywords for the IBAN even with a digit", () => {
    // "0002" is in the IBAN, but four characters are too few to mean one.
    const short: CatRule[] = [{ cat: "parking", kw: ["0002"] }];
    expect(autoCategory("Partei 003", "", "", short, "DE00500000000000100002")).toBe("other");
  });

  it("matches nothing in the IBAN when the bank sent none", () => {
    expect(autoCategory("Max Mustermann", "", "", rules)).toBe("other");
  });

  it("names the creditor's IBAN on a debit and the debtor's on a credit", () => {
    const tx = { _cdtrIban: "DE00CDTR", _dbtrIban: "DE00DBTR" };
    expect(counterpartyIban({ ...tx, amountCents: -100 })).toBe("DE00CDTR");
    expect(counterpartyIban({ ...tx, amountCents: 100 })).toBe("DE00DBTR");
    expect(counterpartyIban({ amountCents: -100 })).toBe("");
  });
});
