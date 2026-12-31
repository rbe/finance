import type { Category, RecurringItem, RecurringRule } from "../../shared/kernel/types.ts";
import { AboCategoryDialog } from "./AboCategoryDialog.tsx";
import { AboReminderDialog } from "./AboReminderDialog.tsx";
import { AboRuleDialog } from "./AboRuleDialog.tsx";
import type { AboWrites } from "./AboWrites.ts";

/** The dialog that is open, with what it changes. */
export type OpenAboDialog =
  | { kind: "category"; item: RecurringItem }
  | { kind: "reminder"; item: RecurringItem }
  | { kind: "rule"; rule: RecurringRule };

interface AboDialogsProps {
  dialog: OpenAboDialog;
  cats: Category[];
  writes: AboWrites;
  failures: string[];
  onClose: () => void;
}

export function AboDialogs({ dialog, cats, writes, failures, onClose }: AboDialogsProps) {
  const shared = { failures, onClose };
  if (dialog.kind === "category") {
    return (
      <AboCategoryDialog
        {...shared}
        item={dialog.item}
        cats={cats}
        pending={writes.categorize.isPending}
        onSave={(catId) => writes.categorize.mutate({ key: dialog.item.key, catId })}
      />
    );
  }
  if (dialog.kind === "reminder") {
    return (
      <AboReminderDialog
        {...shared}
        item={dialog.item}
        onSave={(date) => writes.reminder.mutate({ key: dialog.item.key, date })}
      />
    );
  }
  return (
    <AboRuleDialog
      {...shared}
      rule={dialog.rule}
      cats={cats}
      onSave={writes.saveRule.mutate}
      onDelete={writes.deleteRule.mutate}
    />
  );
}
