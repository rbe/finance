import { DoneButtons, SAVE_LABELS, SaveState, type Autosave } from "@rbe/orgme-ui";
import { useLanguage, useTexts, type Language } from "../language.ts";
import { useProblem } from "../lib/http.ts";

// What a form without a save button shows (ADR-2027-01-01-k7d of rbe/orgme-ui).

const de = {
  invalid: (field: string, reason: string) => `Noch nicht gespeichert. ${field}: ${reason}`,
};
const TEXTS: Record<Language, typeof de> = {
  de,
  en: { invalid: (field, reason) => `Not saved yet. ${field}: ${reason}` },
};

/** The field that keeps a form from being stored, and why. */
export interface InvalidField {
  field: string;
  reason: string;
}

interface SaveLineProps {
  save: Autosave;
  /** What a failed write is called, before its reason. */
  failed: string;
  /** Nothing is said about a form that the owner has not touched. */
  invalid?: InvalidField;
}

export function SaveLine({ save, failed, invalid }: SaveLineProps) {
  const t = useTexts(TEXTS);
  const problem = useProblem();
  return (
    <SaveState
      save={save}
      labels={SAVE_LABELS[useLanguage()]}
      invalid={invalid ? t.invalid(invalid.field, invalid.reason) : ""}
      problemText={(error) => `${failed}: ${problem(error)}`}
    />
  );
}

interface CloseButtonsProps {
  save: Autosave;
  onDone: () => void;
  /** „Done“ submits the form around it. */
  submit?: boolean;
}

/** „Fertig“, and a way out for a change that cannot be stored. */
export function CloseButtons({ save, onDone, submit }: CloseButtonsProps) {
  return (
    <DoneButtons
      save={save}
      onDone={onDone}
      submit={submit}
      labels={SAVE_LABELS[useLanguage()]}
      size="sm"
    />
  );
}
