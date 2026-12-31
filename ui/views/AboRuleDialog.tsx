import { Btn } from "@rbe/orgme-ui";
import { useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import type { Category, RecurringRule } from "../../shared/kernel/types.ts";
import { useTexts } from "../language.ts";
import { AboDialog } from "./AboDialog.tsx";
import { AboRuleFields } from "./AboRuleFields.tsx";
import { readNumbers, typedNumbersOf } from "./AboRuleNumbers.ts";
import { TEXTS } from "./Abos.texts.ts";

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
  onSave: (rule: RecurringRule) => void;
  onDelete: (id: string) => void;
}

/** The draft of a rule and its typed numbers. Saving reads the numbers first. */
function useRuleForm(rule: RecurringRule, onSave: (rule: RecurringRule) => void) {
  const [draft, setDraft] = useState(rule);
  const [typed, setTyped] = useState(() => typedNumbersOf(rule));
  const [refused, setRefused] = useState(false);
  const form = useRef<HTMLDivElement>(null);
  const read = readNumbers(draft, typed);
  const invalid = refused && "invalid" in read ? read.invalid : [];
  function save() {
    if ("rule" in read) return onSave(read.rule);
    // The error must be at the field when the focus gets there.
    flushSync(() => setRefused(true));
    form.current?.querySelector<HTMLInputElement>(`[name="${read.invalid[0]}"]`)?.focus();
  }
  return { form, draft, setDraft, typed, setTyped, invalid, save };
}

/** Changes a standing order, or a recurring income. */
export function AboRuleDialog(props: AboRuleDialogProps) {
  const { rule, cats, failures, onClose, onSave, onDelete } = props;
  const t = useTexts(TEXTS);
  const { form, draft, setDraft, typed, setTyped, invalid, save } = useRuleForm(rule, onSave);
  return (
    <AboDialog
      title={t.editRule[rule.direction]}
      subject={draft.label}
      failures={failures}
      onClose={onClose}
    >
      <div ref={form} className="fin-stack">
        <AboRuleFields
          draft={draft}
          onChange={setDraft}
          cats={cats}
          typed={typed}
          onType={setTyped}
          invalid={invalid}
        />
      </div>
      <div className="ui-modal-actions">
        <DeleteRule rule={rule} onDelete={() => onDelete(draft.id)} />
        <Btn variant="ghost" onClick={onClose}>
          {t.cancel}
        </Btn>
        <Btn onClick={save}>{t.save}</Btn>
      </div>
    </AboDialog>
  );
}
