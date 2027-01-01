import { Btn } from "@rbe/orgme-ui";
import { useState } from "react";
import type { Category, RecurringItem } from "../../shared/kernel/types.ts";
import { useTexts } from "../language.ts";
import { DynIcon } from "../lib/icons.tsx";
import { AboDialog } from "./AboDialog.tsx";
import { TEXTS } from "./Abos.texts.ts";

interface ChoiceProps {
  cats: Category[];
  chosen: string;
  onChoose: (catId: string) => void;
}

function CategoryChoice({ cats, chosen, onChoose }: ChoiceProps) {
  const t = useTexts(TEXTS);
  return (
    <div className="fin-abo-choice" role="group" aria-label={t.chooseCategory}>
      {cats.map((category) => (
        <button
          key={category.id}
          type="button"
          className="ui-chip fin-inline"
          aria-pressed={category.id === chosen}
          onClick={() => onChoose(category.id)}
        >
          <DynIcon name={category.icon} size={16} />
          {category.label}
        </button>
      ))}
    </div>
  );
}

interface AboCategoryDialogProps {
  item: RecurringItem;
  cats: Category[];
  pending: boolean;
  failures: string[];
  onClose: () => void;
  onSave: (catId: string) => void;
}

/** Sets one category for every booking of a series. */
export function AboCategoryDialog(props: AboCategoryDialogProps) {
  const { item, cats, pending, failures, onClose, onSave } = props;
  const t = useTexts(TEXTS);
  const [picked, setPicked] = useState<string | null>(null);
  const chosen = picked ?? item.transactions[0]?.cat ?? cats[0]?.id ?? "";
  return (
    <AboDialog title={t.categorizeAll} subject={item.desc} failures={failures} onClose={onClose}>
      <CategoryChoice cats={cats} chosen={chosen} onChoose={setPicked} />
      <p className="fin-hint">{t.categorizeNote(item.count)}</p>
      <div className="ui-modal-actions">
        <Btn variant="ghost" onClick={onClose}>
          {t.cancel}
        </Btn>
        <Btn disabled={!chosen || pending} onClick={() => onSave(chosen)}>
          {pending ? t.categorizing : t.categorizeConfirm}
        </Btn>
      </div>
    </AboDialog>
  );
}
