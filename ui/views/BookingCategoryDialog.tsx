import { Badge, Btn, Modal } from "@rbe/orgme-ui";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { X } from "lucide-react";
import { useState, type CSSProperties } from "react";
import { fmtCents } from "../../shared/kernel/format.ts";
import type { Category, TxRow } from "../../shared/kernel/types.ts";
import type { CatRule } from "../../shared/ledger/categorize.ts";
import { Alert } from "../components/Alert.tsx";
import { useTexts } from "../language.ts";
import { useProblem } from "../lib/http.ts";
import { DynIcon } from "../lib/icons.tsx";
import { invalidateLedgerData, ledgerKeys, useLedgerApi } from "../lib/ledgerApi.ts";
import { useCatRulesQuery } from "../lib/ledgerQueries.ts";
import { signClass } from "./BookingList.tsx";
import { TEXTS } from "./Haushaltsbuch.texts.ts";

interface Choice {
  cat: string;
  /** Empty means: add no keyword to the rules. */
  keyword: string;
}

function withKeyword(rules: CatRule[], { cat, keyword }: Choice): CatRule[] {
  if (!rules.some((rule) => rule.cat === cat)) return [...rules, { cat, kw: [keyword] }];
  return rules.map((rule) =>
    rule.cat === cat && !rule.kw.includes(keyword) ? { ...rule, kw: [...rule.kw, keyword] } : rule,
  );
}

function useRecategorize(row: TxRow, onDone: () => void) {
  const api = useLedgerApi();
  const queryClient = useQueryClient();
  return useMutation({
    meta: { errorHandledLocally: true },
    mutationFn: async (choice: Choice) => {
      await api.tx.patchMeta(row.date.slice(0, 7), row.txId, { catOverride: choice.cat });
      if (!choice.keyword) return;
      await api.catRules.set(withKeyword(await api.catRules.get(), choice));
    },
    onSuccess: async () => {
      onDone();
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ledgerKeys.catRules() }),
        invalidateLedgerData(queryClient),
      ]);
    },
  });
}

/** The keywords of the rules that stand in the texts of the booking. */
function matchesOf(row: TxRow, rules: CatRule[], cats: Category[]) {
  const hay = `${row.desc} ${row._remit ?? ""} ${row._addl ?? ""}`.toLowerCase();
  return rules.flatMap((rule) => {
    const cat = cats.find(({ id }) => id === rule.cat);
    if (!cat) return [];
    return rule.kw.filter((kw) => hay.includes(kw)).map((kw) => ({ cat, kw }));
  });
}

function Reasons({ row, cats }: { row: TxRow; cats: Category[] }) {
  const t = useTexts(TEXTS);
  const problem = useProblem();
  const rules = useCatRulesQuery();
  if (rules.isError) return <Alert messages={[`${t.loadFailed}: ${problem(rules.error)}`]} />;
  if (rules.data === undefined) return null;
  const matches = matchesOf(row, rules.data, cats);
  if (matches.length === 0) return <p className="fin-hint">{t.noKeyword}</p>;
  return (
    <div>
      <p className="fin-hint">{t.because}</p>
      <div className="fin-buch-badges">
        {matches.map(({ cat, kw }) => (
          <Badge key={`${cat.id}-${kw}`}>
            <span className="fin-inline">
              <span className="fin-dot" style={{ "--cat": cat.color } as CSSProperties} />
              {cat.label} · {kw}
            </span>
          </Badge>
        ))}
      </div>
    </div>
  );
}

interface PicksProps {
  cats: Category[];
  value: string;
  onChange: (cat: string) => void;
}

function CategoryPicks({ cats, value, onChange }: PicksProps) {
  const t = useTexts(TEXTS);
  return (
    <div className="fin-buch-picks" role="group" aria-label={t.categories}>
      {cats.map((cat) => (
        <button
          key={cat.id}
          type="button"
          className="ui-chip"
          aria-pressed={value === cat.id}
          onClick={() => onChange(cat.id)}
        >
          <span className="fin-inline">
            <DynIcon name={cat.icon} size={16} color={cat.color} />
            {cat.label}
          </span>
        </button>
      ))}
    </div>
  );
}

function DialogHead({ row, onClose }: { row: TxRow; onClose: () => void }) {
  const t = useTexts(TEXTS);
  return (
    <div className="fin-pair">
      <div>
        <h2 id="buch-recat-title">{t.assign}</h2>
        <div>{row.desc}</div>
        <div className={`fin-num ${signClass(row.amountCents)}`}>
          {fmtCents(row.amountCents, true)}
        </div>
      </div>
      <div>
        <Btn variant="ghost" size="sm" aria-label={t.close} onClick={onClose}>
          <X size={16} aria-hidden="true" />
        </Btn>
      </div>
    </div>
  );
}

function KeywordField({ value, onChange }: { value: string; onChange: (next: string) => void }) {
  const t = useTexts(TEXTS);
  return (
    <div className="fin-field">
      <label htmlFor="buch-recat-keyword">{t.keyword}</label>
      <input
        id="buch-recat-keyword"
        value={value}
        placeholder={t.keywordHint}
        aria-describedby="buch-recat-help"
        onChange={(e) => onChange(e.target.value)}
      />
      <p id="buch-recat-help" className="fin-hint">
        {t.keywordHelp}
      </p>
    </div>
  );
}

interface BookingCategoryDialogProps {
  row: TxRow;
  cats: Category[];
  onClose: () => void;
}

/** Gives a booking another category and, on request, teaches the rules a keyword. */
export function BookingCategoryDialog({ row, cats, onClose }: BookingCategoryDialogProps) {
  const t = useTexts(TEXTS);
  const problem = useProblem();
  const [cat, setCat] = useState(row.cat);
  const [keyword, setKeyword] = useState("");
  const save = useRecategorize(row, onClose);
  return (
    <Modal onClose={onClose} labelledBy="buch-recat-title">
      <div className="fin-stack">
        <DialogHead row={row} onClose={onClose} />
        <Alert messages={save.error ? [`${t.saveFailed}: ${problem(save.error)}`] : []} />
        <Reasons row={row} cats={cats} />
        <CategoryPicks cats={cats} value={cat} onChange={setCat} />
        <KeywordField value={keyword} onChange={setKeyword} />
        <div className="ui-modal-actions">
          <Btn variant="ghost" size="sm" onClick={onClose}>
            {t.cancel}
          </Btn>
          <Btn
            size="sm"
            onClick={() => save.mutate({ cat, keyword: keyword.trim().toLowerCase() })}
          >
            {t.save}
          </Btn>
        </div>
      </div>
    </Modal>
  );
}
