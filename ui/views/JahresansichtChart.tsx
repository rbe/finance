import { Card } from "@rbe/orgme-ui";
import { Bar, ComposedChart, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import type { JahresMonthRow } from "../../shared/kernel/types.ts";
import { ChartTip } from "../components/ChartTip.tsx";
import { useTexts } from "../language.ts";
import { AXIS, inThousands } from "../lib/chart.ts";
import { useMonthNames } from "../lib/monthNames.ts";
import { TEXTS } from "./Jahresansicht.texts.ts";

function Legend() {
  const t = useTexts(TEXTS);
  const series = [
    { name: t.income, color: "var(--ok)" },
    { name: t.expenses, color: "var(--bad)" },
    { name: t.cumulative, color: "var(--accent)" },
  ];
  return (
    <p className="fin-legend">
      {series.map(({ name, color }) => (
        <span key={name} className="fin-inline">
          <span className="fin-legend-line" style={{ color }} />
          {name}
        </span>
      ))}
    </p>
  );
}

/** Income and expenses of all twelve months, with the running balance on its own axis. */
export function JahresansichtChart({ monthly }: { monthly: JahresMonthRow[] }) {
  const t = useTexts(TEXTS);
  const { abbreviation } = useMonthNames();
  const points = monthly.map((row) => ({ ...row, name: abbreviation(row.month) }));
  return (
    <Card title={t.chart}>
      <div role="img" aria-label={t.chart}>
        <ResponsiveContainer width="100%" height={220}>
          <ComposedChart data={points}>
            <XAxis dataKey="name" {...AXIS} />
            <YAxis yAxisId="month" {...AXIS} tickFormatter={inThousands} />
            <YAxis yAxisId="total" orientation="right" {...AXIS} tickFormatter={inThousands} />
            <Tooltip content={<ChartTip />} />
            <Bar
              isAnimationActive={false}
              yAxisId="month"
              dataKey="incomeCents"
              name={t.income}
              fill="var(--ok)"
            />
            <Bar
              isAnimationActive={false}
              yAxisId="month"
              dataKey="expenseCents"
              name={t.expenses}
              fill="var(--bad)"
            />
            <Line
              isAnimationActive={false}
              yAxisId="total"
              type="monotone"
              dataKey="kumuliertCents"
              name={t.cumulative}
              stroke="var(--accent)"
              strokeWidth={2}
              dot={false}
            />
          </ComposedChart>
        </ResponsiveContainer>
      </div>
      <Legend />
    </Card>
  );
}
