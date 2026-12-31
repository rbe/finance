import { Btn } from "@rbe/orgme-ui";
import { useId, useState } from "react";
import type { RecurringItem } from "../../shared/kernel/types.ts";
import { useTexts } from "../language.ts";
import { AboDialog } from "./AboDialog.tsx";
import { TEXTS } from "./Abos.texts.ts";

interface AboReminderDialogProps {
  item: RecurringItem;
  failures: string[];
  onClose: () => void;
  /** `null` removes the reminder. */
  onSave: (date: string | null) => void;
}

export function AboReminderDialog({ item, failures, onClose, onSave }: AboReminderDialogProps) {
  const t = useTexts(TEXTS);
  const dateId = useId();
  const [date, setDate] = useState(item.reminder ?? "");
  return (
    <AboDialog title={t.reminderTitle} subject={item.desc} failures={failures} onClose={onClose}>
      <div className="fin-field">
        <label htmlFor={dateId}>{t.reminderDate}</label>
        <input id={dateId} type="date" value={date} onChange={(e) => setDate(e.target.value)} />
      </div>
      <div className="ui-modal-actions">
        <Btn variant="ghost" onClick={onClose}>
          {t.cancel}
        </Btn>
        <Btn onClick={() => onSave(date || null)}>{t.save}</Btn>
      </div>
    </AboDialog>
  );
}
