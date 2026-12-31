import { Card } from "@rbe/orgme-ui";
import { useId } from "react";
import { Bar, ComposedChart, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import type { JahresMonthRow } from "../../shared/kernel/types.ts";
import { ChartTip } from "../components/ChartTip.tsx";
import { useTexts } from "../language.ts";
import { AXIS, inThousands } from "../lib/chart.ts";
import { useMonthNames } from "../lib/monthNames.ts";
import { TEXTS } from "./Jahresansicht.texts.ts";

/** The expenses are hatched, so that colour alone does not tell the bars apart. */
function Hatch({ id }: { id: string }) {
  return (
    <svg className="fin-jahr-patterns" width="0" height="0" aria-hidden="true">
      <defs>
        <pattern
          id={id}
          width="6"
          height="6"
          patternUnits="userSpaceOnUse"
          patternTransform="rotate(45)"
        >
          <rect width="6" height="6" fill="var(--bad)" />
          <rect width="2" height="6" fill="var(--surface)" />
        </pattern>
      </defs>
    </svg>
  );
}

function BoxMark({ fill }: { fill: string }) {
  return (
    <svg width="12" height="12" aria-hidden="true">
      <rect width="12" height="12" fill={fill} />
    </svg>
  );
}

function Legend({ hatch }: { hatch: string }) {
  const t = useTexts(TEXTS);
  return (
    <p className="fin-legend">
      <span className="fin-inline">
        <BoxMark fill="var(--ok)" />
        {t.income}
      </span>
      <span className="fin-inline">
        <BoxMark fill={hatch} />
        {t.expenses}
      </span>
      <span className="fin-inline">
        <span className="fin-legend-line" style={{ color: "var(--accent)" }} />
        {t.cumulative}
      </span>
    </p>
  );
}

/** Income and expenses of all twelve months, with the running balance on its own axis. */
export function JahresansichtChart({ monthly }: { monthly: JahresMonthRow[] }) {
  const t = useTexts(TEXTS);
  const { abbreviation } = useMonthNames();
  // The id of useId holds characters that url(#...) does not take everywhere.
  const hatchId = `fin-hatch-${useId().replace(/[^a-zA-Z0-9-]/g, "")}`;
  const hatch = `url(#${hatchId})`;
  const points = monthly.map((row) => ({ ...row, name: abbreviation(row.month) }));
  return (
    <Card title={t.chart}>
      <Hatch id={hatchId} />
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
              fill={hatch}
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
      <Legend hatch={hatch} />
    </Card>
  );
}
