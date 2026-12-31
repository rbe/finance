import { Btn, Card } from "@rbe/orgme-ui";
import { useQuery } from "@tanstack/react-query";
import { useId, useState, type FormEvent } from "react";
import { priceE4ToGermanInput } from "../../shared/ledger/depot.ts";
import { Alert } from "../components/Alert.tsx";
import { useTexts } from "../language.ts";
import { useProblem } from "../lib/http.ts";
import { ledgerKeys, useLedgerApi, type DepotWhatIfQuery } from "../lib/ledgerApi.ts";
import { TEXTS } from "./DepotDetail.texts.ts";
import { DepotWhatIfResult } from "./DepotWhatIfResult.tsx";

type Side = DepotWhatIfQuery["side"];

/** The answer for the values of the last calculation, not for each keystroke. */
function useWhatIf(isin: string) {
  const api = useLedgerApi();
  const [asked, setAsked] = useState<DepotWhatIfQuery | null>(null);
  const query = useQuery({
    // Before the first calculation the query is disabled, so this key is never fetched.
    queryKey: ledgerKeys.depotWhatIf(asked ?? { isin, side: "buy", qty: "", price: "", fee: "" }),
    queryFn: () => api.stats.depotWhatIf(asked!),
    enabled: asked !== null,
    retry: false,
  });
  return { query, ask: setAsked };
}

function SideChoice({ side, onChange }: { side: Side; onChange: (side: Side) => void }) {
  const t = useTexts(TEXTS);
  const name = useId();
  const choices: [Side, string][] = [
    ["sell", t.sell],
    ["buy", t.buy],
  ];
  return (
    <div role="radiogroup" aria-label={t.side} className="fin-toolbar">
      {choices.map(([value, label]) => (
        <label key={value} className="fin-inline">
          <input
            type="radio"
            name={name}
            checked={side === value}
            onChange={() => onChange(value)}
          />
          {label}
        </label>
      ))}
    </div>
  );
}

interface NumberFieldProps {
  label: string;
  value: string;
  onChange: (value: string) => void;
  optional?: boolean;
}

function NumberField({ label, value, onChange, optional = false }: NumberFieldProps) {
  const id = useId();
  return (
    <div className="fin-field">
      <label htmlFor={id}>{label}</label>
      <input
        id={id}
        type="text"
        inputMode="decimal"
        autoComplete="off"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        required={!optional}
      />
    </div>
  );
}

interface DepotWhatIfFormProps {
  isin: string;
  name: string;
  /** The effective price, the first price of the form. */
  priceE4: number;
  /** A watched security that is not held has no sale to compute. */
  buyOnly?: boolean;
}

/** One hypothetical trade. The values go as typed, and the server computes (ADR-0001). */
export function DepotWhatIfForm({ isin, name, priceE4, buyOnly = false }: DepotWhatIfFormProps) {
  const t = useTexts(TEXTS);
  const problem = useProblem();
  const [side, setSide] = useState<Side>(buyOnly ? "buy" : "sell");
  const [qty, setQty] = useState("");
  const [price, setPrice] = useState(() => priceE4ToGermanInput(priceE4));
  const [fee, setFee] = useState("");
  const { query, ask } = useWhatIf(isin);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    ask({ isin, side, qty, price, fee });
  };

  return (
    <Card title={t.whatIf}>
      <form className="fin-form" aria-label={t.whatIfFor(name)} onSubmit={submit}>
        {buyOnly ? (
          <p className="fin-hint">{t.buyOnly}</p>
        ) : (
          <SideChoice side={side} onChange={setSide} />
        )}
        <div className="fin-toolbar">
          <NumberField label={t.pieces} value={qty} onChange={setQty} />
          <NumberField label={t.priceInput} value={price} onChange={setPrice} />
          <NumberField label={t.feeInput} value={fee} onChange={setFee} optional />
        </div>
        <div>
          <Btn type="submit" size="sm" disabled={query.isFetching}>
            {t.compute}
          </Btn>
        </div>
      </form>
      <Alert messages={query.error ? [problem(query.error)] : []} />
      <div aria-live="polite">
        {query.data && !query.error && <DepotWhatIfResult r={query.data} />}
      </div>
      <p className="fin-hint">{t.whatIfNote}</p>
    </Card>
  );
}
