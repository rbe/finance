import { leaveWhenStored, useAutosave } from "@rbe/orgme-ui";
import { useId, useState } from "react";
import type { RecurringItem } from "../../shared/kernel/types.ts";
import { CloseButtons, SaveLine } from "../components/SaveLine.tsx";
import { useTexts } from "../language.ts";
import { useStoreWrite } from "../lib/storeWrite.ts";
import { AboDialog } from "./AboDialog.tsx";
import { TEXTS } from "./Abos.texts.ts";

interface AboReminderDialogProps {
  item: RecurringItem;
  failures: string[];
  onClose: () => void;
  /** `null` removes the reminder. It rejects when nothing was stored. */
  onStore: (date: string | null) => Promise<unknown>;
}

/** The typed date, and whether the field holds no whole date. */
function useReminderDate(stored: string) {
  const [typed, setTyped] = useState({ date: stored, unfinished: false });
  // A year that is still being typed gives a date of a year such as 0002.
  const invalid = typed.unfinished || (typed.date !== "" && typed.date < "1900");
  return { typed, setTyped, invalid };
}

export function AboReminderDialog({ item, failures, onClose, onStore }: AboReminderDialogProps) {
  const t = useTexts(TEXTS);
  const dateId = useId();
  const { typed, setTyped, invalid } = useReminderDate(item.reminder ?? "");
  const write = useStoreWrite(({ date }: { date: string | null }) => onStore(date));
  const save = useAutosave(invalid ? null : { date: typed.date || null }, write, { typed });
  const close = () => void leaveWhenStored(save, onClose);
  return (
    <AboDialog title={t.reminderTitle} subject={item.desc} failures={failures} onClose={close}>
      <div className="fin-field" onBlur={save.onBlur}>
        <label htmlFor={dateId}>{t.reminderDate}</label>
        <input
          id={dateId}
          type="date"
          value={typed.date}
          aria-invalid={invalid}
          onChange={(e) =>
            setTyped({ date: e.target.value, unfinished: e.target.validity.badInput })
          }
        />
      </div>
      <SaveLine
        save={save}
        failed={t.failed.reminder}
        invalid={invalid ? { field: t.reminderDate, reason: t.dateInvalid } : undefined}
      />
      <div className="ui-modal-actions">
        <CloseButtons save={save} onDone={onClose} />
      </div>
    </AboDialog>
  );
}
