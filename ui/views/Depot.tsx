import { EmptyState, PageHead } from "@rbe/orgme-ui";
import type { DepotStats } from "../../shared/ledger/depot.ts";
import { Loaded } from "../components/Loaded.tsx";
import { useTexts } from "../language.ts";
import { TEXTS } from "./Depot.texts.ts";
import { useDepotStats } from "./DepotData.ts";
import { DepotPositions } from "./DepotPositions.tsx";
import { DepotQuestions } from "./DepotQuestions.tsx";
import { DepotBookedOnly, DepotCashFlows, DepotCosts, DepotUnassigned } from "./DepotSections.tsx";
import { DepotUpload } from "./DepotUpload.tsx";
import { DepotWatched } from "./DepotWatched.tsx";
import "./depot.css";

function DepotContent({ data }: { data: DepotStats }) {
  const t = useTexts(TEXTS);
  const held = data.positions.length > 0;
  const booked = data.bookingCount > 0;
  return (
    <>
      {held ? (
        <DepotPositions positions={data.positions} totals={data.totals} />
      ) : (
        <EmptyState>{t.empty}</EmptyState>
      )}
      {data.watchAsOf && data.watched.length > 0 && (
        <DepotWatched rows={data.watched} asOf={data.watchAsOf} />
      )}
      {(held || booked) && <DepotCosts data={data} />}
      {data.bookedOnly.length > 0 && <DepotBookedOnly rows={data.bookedOnly} />}
      {data.unassigned.length > 0 && <DepotUnassigned rows={data.unassigned} />}
      {booked && <DepotCashFlows data={data} />}
      {(held || booked) && <DepotQuestions />}
    </>
  );
}

export function Depot() {
  const t = useTexts(TEXTS);
  const query = useDepotStats();
  const asOf = query.data?.asOf;
  return (
    <div className="fin-page">
      <PageHead title={t.title} sub={asOf ? t.titleAsOf(asOf) : undefined} />
      <DepotUpload />
      <Loaded query={query}>{(data) => <DepotContent data={data} />}</Loaded>
    </div>
  );
}
