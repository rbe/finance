import { Badge, DescriptionList } from "@rbe/orgme-ui";
import type { ReactNode } from "react";
import type { Transaction } from "../../shared/kernel/types.ts";
import { useTexts } from "../language.ts";
import { TEXTS } from "./TransactionDetail.texts.ts";

type Item = [string, ReactNode];
type Texts = (typeof TEXTS)["de"];

/** The words of the booking text that other fields of the panel already show. */
const CAPTURED = [
  "APPLE PAY",
  "FOLGELASTSCHRIFT",
  "ERSTLASTSCHRIFT",
  "ÜBERWEISUNG",
  "GIROCARD",
  "GIRO",
];

const mono = (value: string) => <span className="fin-mono">{value}</span>;

/** The pairs that have a value. */
function present(pairs: Array<[string, ReactNode]>): Item[] {
  return pairs.filter(([, value]) => Boolean(value));
}

function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="fin-buch-group">
      <h4 className="ui-section-title">{title}</h4>
      {children}
    </section>
  );
}

function ListGroup({ title, items }: { title: string; items: Item[] }) {
  if (items.length === 0) return null;
  return (
    <Group title={title}>
      <DescriptionList items={items} />
    </Group>
  );
}

/** The other side of the booking: the payee of an expense, the payer of an income. */
function Counterparty({ tx }: { tx: Transaction }) {
  const t = useTexts(TEXTS);
  const expense = tx.amountCents < 0;
  const name = expense ? tx._ultCdtr || tx._cdtrNm : tx._dbtrNm;
  const institution = tx._cdtrNm && tx._cdtrNm !== name ? tx._cdtrNm : null;
  const iban = expense ? tx._cdtrIban : tx._dbtrIban;
  const bic = expense ? tx._cdtrBic : tx._dbtrBic;
  if (name === tx.desc && !iban && !bic && !institution) return null;
  const items = present([
    [t.name, name !== tx.desc && name],
    [t.institution, institution],
    ["IBAN", iban && mono(iban)],
    ["BIC", bic && mono(bic)],
  ]);
  return <ListGroup title={expense ? t.payee : t.payer} items={items} />;
}

function OwnSide({ tx }: { tx: Transaction }) {
  const t = useTexts(TEXTS);
  const expense = tx.amountCents < 0;
  const name = expense ? tx._dbtrNm : tx._ultCdtr || tx._cdtrNm;
  const iban = expense ? tx._dbtrIban : tx._cdtrIban;
  const bic = expense ? tx._dbtrBic : tx._cdtrBic;
  // A BIC alone does not make a group.
  if (!name && !iban) return null;
  const items = present([
    [t.name, name],
    ["IBAN", iban && mono(iban)],
    ["BIC", bic && mono(bic)],
  ]);
  return <ListGroup title={expense ? t.payer : t.payee} items={items} />;
}

function Remittance({ tx }: { tx: Transaction }) {
  const t = useTexts(TEXTS);
  if (!tx._remit) return null;
  return (
    <Group title={t.remittance}>
      <p>{tx._remit}</p>
      {tx._remitStrd && tx._remitStrd !== tx._remit && (
        <p className="fin-hint">
          {t.remittanceRef}: {tx._remitStrd}
        </p>
      )}
    </Group>
  );
}

function mandateType(addl: string | undefined, t: Texts): string | null {
  if (addl?.includes("ERSTLASTSCHRIFT")) return t.firstDebit;
  return addl?.includes("FOLGELASTSCHRIFT") ? t.followingDebit : null;
}

const badge = (value: string) => <Badge tone="warn">{value}</Badge>;

function Mandate({ tx }: { tx: Transaction }) {
  const t = useTexts(TEXTS);
  if (!tx._mndtId) return null;
  const type = mandateType(tx._addl, t);
  const items = present([
    [t.mandateRef, mono(tx._mndtId)],
    [t.type, type && badge(type)],
  ]);
  return <ListGroup title={t.mandate} items={items} />;
}

function purposeValue(code: string, t: Texts) {
  return (
    <>
      {t.purposes[code] ?? code} <span className="fin-hint">({code})</span>
    </>
  );
}

function References({ tx }: { tx: Transaction }) {
  const t = useTexts(TEXTS);
  const endToEnd = tx._e2eId !== "NOTPROVIDED" && tx._e2eId;
  const items = present([
    [t.endToEnd, endToEnd && mono(endToEnd)],
    [t.bankRef, tx._bankRef && mono(tx._bankRef)],
    [t.txCode, tx._txCd && mono(tx._txCd)],
    [t.purpose, tx._purp && purposeValue(tx._purp, t)],
    [t.currency, tx._ccy && badge(tx._ccy)],
    [t.status, tx._sts && badge(tx._sts)],
    [t.structuredRef, !tx._remit && tx._remitStrd && mono(tx._remitStrd)],
  ]);
  return <ListGroup title={t.references} items={items} />;
}

/** The booking text of the bank, when it says more than the description. */
function extraBookingText(tx: Transaction): string | null {
  if (!tx._addl) return null;
  const rest = tx._addl
    .replace(new RegExp(CAPTURED.join("|"), "gi"), "")
    .replace(/\s{2,}/g, " ")
    .trim();
  const repeats = rest.toLowerCase().includes(tx.desc.toLowerCase().slice(0, 8));
  return rest.length > 10 && !repeats ? rest : null;
}

function BookingText({ tx }: { tx: Transaction }) {
  const t = useTexts(TEXTS);
  const text = extraBookingText(tx);
  if (!text) return null;
  return (
    <Group title={t.bookingText}>
      <p className="fin-mono">{text}</p>
    </Group>
  );
}

/** What the bank sent about one booking. */
export function TransactionDetail({ tx }: { tx: Transaction }) {
  return (
    <div className="fin-buch-detail">
      <Counterparty tx={tx} />
      <OwnSide tx={tx} />
      <Remittance tx={tx} />
      <Mandate tx={tx} />
      <References tx={tx} />
      <BookingText tx={tx} />
    </div>
  );
}
