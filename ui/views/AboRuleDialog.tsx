import { Btn, leaveWhenStored, useAutosave } from "@rbe/orgme-ui";
import { useEffect, useState } from "react";
import type { Category, RecurringRule } from "../../shared/kernel/types.ts";
import { CloseButtons, SaveLine, type InvalidField } from "../components/SaveLine.tsx";
import { useTexts } from "../language.ts";
import { useStoreWrite } from "../lib/storeWrite.ts";
import { AboDialog } from "./AboDialog.tsx";
import { AboRuleFields } from "./AboRuleFields.tsx";
import { readNumbers, typedNumbersOf, type NumberField } from "./AboRuleNumbers.ts";
import { TEXTS, type AboTexts } from "./Abos.texts.ts";

/** How long the second click that deletes stays possible. */
const CONFIRM_MS = 2500;

function DeleteRule({ rule, onDelete }: { rule: RecurringRule; onDelete: () => void }) {
  const t = useTexts(TEXTS);
  const [confirming, setConfirming] = useState(false);
  useEffect(() => {
    if (!confirming) return;
    const timer = setTimeout(() => setConfirming(false), CONFIRM_MS);
    return () => clearTimeout(timer);
  }, [confirming]);
  return (
    <span className="fin-abo-delete">
      <Btn
        variant="secondary"
        className="fin-bad"
        aria-label={
          confirming ? t.confirmDeleteRule(rule.label) : t.deleteRule[rule.direction](rule.label)
        }
        onClick={() => (confirming ? onDelete() : setConfirming(true))}
      >
        {confirming ? t.confirmDelete : t.delete}
      </Btn>
    </span>
  );
}

interface AboRuleDialogProps {
  rule: RecurringRule;
  cats: Category[];
  failures: string[];
  onClose: () => void;
  /** It rejects when the rule was not stored. */
  onStore: (rule: RecurringRule) => Promise<unknown>;
  onDelete: (id: string) => void;
}

/** The first field that keeps the rule from being stored. */
function firstInvalid(
  label: string,
  numbers: NumberField[],
  t: AboTexts,
): InvalidField | undefined {
  if (!label.trim()) return { field: t.name, reason: t.nameMissing };
  const [number] = numbers;
  return number && { field: t[number], reason: t.invalid[number] };
}

/** The draft of a rule and its typed numbers. A valid change is stored at once. */
function useRuleForm(rule: RecurringRule, onStore: AboRuleDialogProps["onStore"]) {
  const t = useTexts(TEXTS);
  const [draft, setDraft] = useState(rule);
  const [typed, setTyped] = useState(() => typedNumbersOf(rule));
  const read = readNumbers(draft, typed);
  const invalid = "invalid" in read ? read.invalid : [];
  const problem = firstInvalid(draft.label, invalid, t);
  const value = "rule" in read && !problem ? read.rule : null;
  // A rule binds bookings, so half an amount or half an IBAN must not reach the server.
  const save = useAutosave(value, useStoreWrite(onStore), {
    typed: { draft, typed },
    holdWhileTyping: true,
  });
  return { draft, setDraft, typed, setTyped, invalid, problem, save };
}

/** Changes a standing order, or a recurring income. */
export function AboRuleDialog(props: AboRuleDialogProps) {
  const { rule, cats, failures, onClose, onStore, onDelete } = props;
  const t = useTexts(TEXTS);
  const { draft, setDraft, typed, setTyped, invalid, problem, save } = useRuleForm(rule, onStore);

  /** A change that still waits must not go to a rule that is gone. */
  async function remove() {
    if (!(await save.flush())) save.discard();
    onDelete(draft.id);
  }

  return (
    <AboDialog
      title={t.editRule[rule.direction]}
      subject={draft.label}
      failures={failures}
      onClose={() => void leaveWhenStored(save, onClose)}
    >
      <div className="fin-stack" onBlur={save.onBlur}>
        <AboRuleFields
          draft={draft}
          onChange={setDraft}
          cats={cats}
          typed={typed}
          onType={setTyped}
          invalid={invalid}
        />
      </div>
      <SaveLine save={save} failed={t.failed.saveRule} invalid={problem} />
      <div className="ui-modal-actions">
        <DeleteRule rule={rule} onDelete={() => void remove()} />
        <CloseButtons save={save} onDone={onClose} />
      </div>
    </AboDialog>
  );
}
