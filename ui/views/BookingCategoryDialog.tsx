import { Badge, Btn, Modal, leaveWhenStored, useAutosave, type Autosave } from "@rbe/orgme-ui";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { X } from "lucide-react";
import { useEffect, useState, type CSSProperties, type FormEvent } from "react";
import { fmtCents } from "../../shared/kernel/format.ts";
import type { Category, TxRow } from "../../shared/kernel/types.ts";
import type { CatRule } from "../../shared/ledger/categorize.ts";
import { Alert } from "../components/Alert.tsx";
import { CloseButtons, SaveLine } from "../components/SaveLine.tsx";
import { useTexts } from "../language.ts";
import { useProblem } from "../lib/http.ts";
import { DynIcon } from "../lib/icons.tsx";
import { invalidateLedgerData, ledgerKeys, useLedgerApi } from "../lib/ledgerApi.ts";
import { useCatRulesQuery } from "../lib/ledgerQueries.ts";
import { useStoreWrite } from "../lib/storeWrite.ts";
import { signClass } from "./BookingList.tsx";
import { withKeyword } from "./CategoryRules.ts";
import { TEXTS } from "./Haushaltsbuch.texts.ts";

/** Stores the chosen category of the booking. */
function useCategoryStore(row: TxRow) {
  const api = useLedgerApi();
  const queryClient = useQueryClient();
  const { mutateAsync } = useMutation({
    meta: { errorHandledLocally: true },
    mutationFn: (catOverride: string) =>
      api.tx.patchMeta(row.date.slice(0, 7), row.txId, { catOverride }),
    onSuccess: () => void invalidateLedgerData(queryClient),
  });
  return useStoreWrite(mutateAsync);
}

interface NewKeyword {
  cat: string;
  keyword: string;
}

/** Teaches the rules a keyword of a category. `false` when the category has it already. */
function useKeywordAdd(onAdded: (keyword: string) => void) {
  const api = useLedgerApi();
  const queryClient = useQueryClient();
  const add = useStoreWrite(async ({ cat, keyword }: NewKeyword) => {
    const before = await api.catRules.get();
    const next = withKeyword(before, cat, keyword);
    if (next === before) return false;
    await api.catRules.set(next);
    return true;
  });
  return useMutation({
    meta: { errorHandledLocally: true },
    mutationFn: add,
    onSuccess: (isNew, { keyword }) => {
      if (!isNew) return;
      onAdded(keyword);
      void queryClient.invalidateQueries({ queryKey: ledgerKeys.catRules() });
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

interface KeywordFormProps {
  cat: string;
  /** The keyword belongs to a category that is stored. */
  save: Autosave;
}

/** An action of its own: one button adds the keyword to the rules. */
function KeywordForm({ cat, save }: KeywordFormProps) {
  const t = useTexts(TEXTS);
  const problem = useProblem();
  const [keyword, setKeyword] = useState("");
  const tidy = (text: string) => text.trim().toLowerCase();
  // The next keyword that the owner typed in the meantime stays.
  const add = useKeywordAdd((added) => setKeyword((now) => (tidy(now) === added ? "" : now)));
  const typed = tidy(keyword);
  const isKnown = add.data === false && add.variables.keyword === typed;

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (typed && (await save.flush())) add.mutate({ cat, keyword: typed });
  }

  return (
    <form className="fin-field" onSubmit={(event) => void submit(event)}>
      <label htmlFor="buch-recat-keyword">{t.keyword}</label>
      <input
        id="buch-recat-keyword"
        value={keyword}
        placeholder={t.keywordHint}
        aria-describedby="buch-recat-help"
        onChange={(e) => setKeyword(e.target.value)}
      />
      <p id="buch-recat-help" className="fin-hint">
        {t.keywordHelp}
      </p>
      <div>
        <Btn type="submit" variant="secondary" size="sm" disabled={!typed || add.isPending}>
          {t.addKeyword}
        </Btn>
      </div>
      <p className="fin-hint" role="status">
        {isKnown && t.keywordKnown}
        {add.data && !keyword ? t.keywordAdded : ""}
      </p>
      <Alert messages={add.error ? [`${t.keywordFailed}: ${problem(add.error)}`] : []} />
    </form>
  );
}

interface BookingCategoryDialogProps {
  row: TxRow;
  cats: Category[];
  onClose: () => void;
}

/** The chosen category. It is stored as soon as it is chosen. */
function useChosenCategory(row: TxRow) {
  const [cat, setCat] = useState(row.cat);
  const save = useAutosave(cat, useCategoryStore(row));
  const { flush } = save;
  // A click is a whole change, so nothing waits for a further one.
  useEffect(() => void flush(), [cat, flush]);
  return { cat, setCat, save };
}

/** Gives a booking another category and, on request, teaches the rules a keyword. */
export function BookingCategoryDialog({ row, cats, onClose }: BookingCategoryDialogProps) {
  const t = useTexts(TEXTS);
  const { cat, setCat, save } = useChosenCategory(row);
  const close = () => void leaveWhenStored(save, onClose);
  return (
    <Modal onClose={close} labelledBy="buch-recat-title">
      <div className="fin-stack">
        <DialogHead row={row} onClose={close} />
        <Reasons row={row} cats={cats} />
        <CategoryPicks cats={cats} value={cat} onChange={setCat} />
        <SaveLine save={save} failed={t.saveFailed} />
        <KeywordForm cat={cat} save={save} />
        <div className="ui-modal-actions">
          <CloseButtons save={save} onDone={onClose} />
        </div>
      </div>
    </Modal>
  );
}
