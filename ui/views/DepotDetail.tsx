import { Card, EmptyState, PageHead } from "@rbe/orgme-ui";
import { fmtQtyMicro, type DepotStats } from "../../shared/ledger/depot.ts";
import { Loaded } from "../components/Loaded.tsx";
import { useTexts } from "../language.ts";
import { links, useAddressParameter } from "../lib/links.ts";
import { DepotBookingsTable } from "./DepotBookingsTable.tsx";
import { findSecurity, useDepotStats, type DepotSecurity } from "./DepotData.ts";
import { TEXTS } from "./DepotDetail.texts.ts";
import {
  BookedOnlyFacts,
  DividendsByYear,
  PositionCosts,
  PositionFacts,
  WatchedFacts,
} from "./DepotFacts.tsx";
import { TEXTS as SECTION_TEXTS } from "./DepotSections.texts.ts";
import { DepotWhatIfForm } from "./DepotWhatIfForm.tsx";
import "./depot.css";

function ReconciliationNote({ security }: { security: DepotSecurity }) {
  const { reconciliation } = useTexts(SECTION_TEXTS);
  const { position, bookedOnly } = security;
  const source = position ?? bookedOnly;
  if (!source) return null;
  const note = reconciliation(
    source.reconciliation,
    fmtQtyMicro(source.orderedQtyMicro),
    fmtQtyMicro(position?.qtyMicro ?? 0),
  );
  return note ? (
    <p className="ui-note" role="note">
      {note}
    </p>
  ) : null;
}

function Bookings({ security }: { security: DepotSecurity }) {
  const t = useTexts(TEXTS);
  const bookings = security.position?.bookings ?? security.bookedOnly?.bookings;
  if (!bookings) return null;
  return (
    <Card title={t.bookings}>
      {bookings.length === 0 ? (
        <EmptyState>{t.noBookings}</EmptyState>
      ) : (
        <DepotBookingsTable rows={bookings} caption={t.bookingsCaption(security.name)} />
      )}
    </Card>
  );
}

function SecurityContent({ security }: { security: DepotSecurity }) {
  const { position, bookedOnly, watched } = security;
  const traded = position ?? watched;
  return (
    <>
      <ReconciliationNote security={security} />
      {position && <PositionFacts p={position} />}
      {bookedOnly && <BookedOnlyFacts b={bookedOnly} />}
      {position && <PositionCosts p={position} />}
      {position && <DividendsByYear years={position.dividendsByYear} />}
      {watched && <WatchedFacts w={watched} />}
      {traded && (
        <DepotWhatIfForm
          key={traded.isin}
          isin={traded.isin}
          name={traded.name}
          priceE4={traded.priceE4}
          buyOnly={!position}
        />
      )}
      <Bookings security={security} />
    </>
  );
}

function Security({ data, isin }: { data: DepotStats; isin: string }) {
  const t = useTexts(TEXTS);
  const security = findSecurity(data, isin);
  return security ? <SecurityContent security={security} /> : <EmptyState>{t.unknown}</EmptyState>;
}

/** The name of the security, with its ISIN, WKN and kind below. */
function SecurityHead({ data, isin }: { data?: DepotStats; isin: string }) {
  const t = useTexts(TEXTS);
  const security = data && findSecurity(data, isin);
  const { position, watched } = security ?? {};
  const sub = [isin, position?.wkn, (position ?? watched)?.kind].filter(Boolean).join(" · ");
  return <PageHead title={security?.name ?? (isin || t.noSecurity)} sub={sub} />;
}

export function DepotDetail() {
  const t = useTexts(TEXTS);
  const [parameter] = useAddressParameter("isin");
  const isin = parameter ?? "";
  const query = useDepotStats();
  return (
    <div className="fin-page">
      <a href={links.depot} className="fin-depot-back">
        <span aria-hidden="true">← </span>
        {t.back}
      </a>
      <SecurityHead data={query.data} isin={isin} />
      <Loaded query={query}>{(data) => <Security data={data} isin={isin} />}</Loaded>
    </div>
  );
}
