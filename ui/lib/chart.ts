/** The look of the axes of a chart. */
export const AXIS = {
  tick: { fill: "var(--muted)", fontSize: 12 },
  axisLine: false,
  tickLine: false,
} as const;

/** The text at an axis: cents (ADR-0016) as thousands of euros. */
export function inThousands(cents: number): string {
  return `${(cents / 100_000).toFixed(1).replace(".", ",")}k`;
}
