import { fmtCents, fmtDate } from "../../shared/kernel/format.ts";
import type { Category, RecurringItem, TxRow } from "../../shared/kernel/types.ts";
import { useTexts } from "../language.ts";
import { AboCategory } from "./AboCategory.tsx";
import { TEXTS } from "./Abos.texts.ts";

function Booking({ booking, cats }: { booking: TxRow; cats: Category[] }) {
  const t = useTexts(TEXTS);
  const category = cats.find(({ id }) => id === booking.cat);
  return (
    <tr>
      <td className="fin-num">{fmtDate(booking.date)}</td>
      <td>{booking.desc}</td>
      <td className="num fin-num">{fmtCents(booking.amountCents, true)}</td>
      <td>{category ? <AboCategory category={category} /> : t.noCategory}</td>
    </tr>
  );
}

/** The bookings that make up one series. */
export function AboBookings({ item, cats }: { item: RecurringItem; cats: Category[] }) {
  const t = useTexts(TEXTS);
  return (
    <div className="ui-scroll">
      <table aria-label={t.bookingsOf(item.desc)}>
        <thead>
          <tr>
            <th>{t.date}</th>
            <th>{t.description}</th>
            <th className="num">{t.amount}</th>
            <th>{t.category}</th>
          </tr>
        </thead>
        <tbody>
          {item.transactions.map((booking) => (
            <Booking key={booking.txId} booking={booking} cats={cats} />
          ))}
        </tbody>
      </table>
    </div>
  );
}
