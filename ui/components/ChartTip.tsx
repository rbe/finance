import { fmtCents } from "../../shared/kernel/format.ts";

interface ChartTipProps {
  active?: boolean;
  payload?: ReadonlyArray<{ name?: string | number; value?: unknown }>;
  label?: string | number;
}

/** The amounts at the pointer of a chart. The series hold integer cents (ADR-0016). */
export function ChartTip({ active, payload, label }: ChartTipProps) {
  if (!active || !payload?.length) return null;
  return (
    <div className="fin-tip">
      {label !== undefined && <strong>{label}</strong>}
      {payload.map(({ name, value }) => (
        <div key={name} className="fin-tip-row">
          <span>{name}</span>
          <span className="fin-num">
            {typeof value === "number" ? fmtCents(value) : String(value)}
          </span>
        </div>
      ))}
    </div>
  );
}
