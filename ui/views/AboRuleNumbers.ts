import { centsToGermanInput, parseGermanAmountToCents } from "../../shared/kernel/money.ts";
import type { RecurringRule } from "../../shared/kernel/types.ts";

/** The numbers of a rule as the owner types them, so that no keystroke is rewritten. */
export interface TypedNumbers {
  expectedAmount: string;
  amountTolerance: string;
  dateTolerance: string;
  dayOfMonth: string;
}

export type NumberField = keyof TypedNumbers;

const DECIMAL = /^(\d+([.,]\d*)?|[.,]\d+)$/;

function germanText(value: number): string {
  return String(value).replace(".", ",");
}

export function typedNumbersOf({ match, schedule }: RecurringRule): TypedNumbers {
  return {
    expectedAmount: centsToGermanInput(match.expectedAmountCents),
    amountTolerance: germanText(match.amountTolerancePct),
    dateTolerance: germanText(match.dateTolerance),
    dayOfMonth: schedule.kind === "weekly" ? "1" : String(schedule.dayOfMonth),
  };
}

/** A tolerance is zero or more, with a comma or a point before the decimals. */
function toleranceOf(typed: string): number | null {
  const text = typed.trim();
  return DECIMAL.test(text) ? Number(text.replace(",", ".")) : null;
}

function dayOf(typed: string): number | null {
  const day = /^\d+$/.test(typed.trim()) ? Number(typed) : 0;
  return day >= 1 && day <= 31 ? day : null;
}

/** The rule with the typed numbers, or the fields that hold no valid number. */
export function readNumbers(
  rule: RecurringRule,
  typed: TypedNumbers,
): { rule: RecurringRule } | { invalid: NumberField[] } {
  const { schedule } = rule;
  const expectedAmountCents = parseGermanAmountToCents(typed.expectedAmount);
  const amountTolerancePct = toleranceOf(typed.amountTolerance);
  const dateTolerance = toleranceOf(typed.dateTolerance);
  // A weekly rule has no day of the month.
  const dayOfMonth = schedule.kind === "weekly" ? 1 : dayOf(typed.dayOfMonth);
  if (
    expectedAmountCents === null ||
    amountTolerancePct === null ||
    dateTolerance === null ||
    dayOfMonth === null
  ) {
    const read = {
      expectedAmount: expectedAmountCents,
      amountTolerance: amountTolerancePct,
      dateTolerance,
      dayOfMonth,
    };
    return { invalid: (Object.keys(read) as NumberField[]).filter((key) => read[key] === null) };
  }
  return {
    rule: {
      ...rule,
      match: { ...rule.match, expectedAmountCents, amountTolerancePct, dateTolerance },
      schedule: schedule.kind === "weekly" ? schedule : { ...schedule, dayOfMonth },
    },
  };
}
