import { Btn } from "@rbe/orgme-ui";
import { useEffect, useState } from "react";
import type { Category, RecurringRule } from "../../shared/kernel/types.ts";
import { useTexts } from "../language.ts";
import { AboDialog } from "./AboDialog.tsx";
import { AboRuleFields } from "./AboRuleFields.tsx";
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

/** Changes a standing order, or a recurring income. */
export function AboRuleDialog(props: AboRuleDialogProps) {
  const { rule, cats, failures, onClose, onSave, onDelete } = props;
  const t = useTexts(TEXTS);
  const [draft, setDraft] = useState(rule);
  return (
    <AboDialog
      title={t.editRule[rule.direction]}
      subject={draft.label}
      failures={failures}
      onClose={onClose}
    >
      <AboRuleFields draft={draft} onChange={setDraft} cats={cats} />
      <div className="ui-modal-actions">
        <DeleteRule rule={rule} onDelete={() => onDelete(draft.id)} />
        <Btn variant="ghost" onClick={onClose}>
          {t.cancel}
        </Btn>
        <Btn onClick={() => onSave(draft)}>{t.save}</Btn>
      </div>
    </AboDialog>
  );
}
