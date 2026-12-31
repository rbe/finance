import { Check } from "lucide-react";
import type { CSSProperties } from "react";
import { useTexts } from "../language.ts";
import { COLORS, ICONS } from "../lib/categories.ts";
import { DynIcon } from "../lib/icons.tsx";
import { TEXTS } from "./CategoryLooks.texts.ts";

interface PickerProps {
  value: string;
  onChange: (value: string) => void;
}

export function IconPicker({ value, onChange }: PickerProps) {
  const t = useTexts(TEXTS);
  return (
    <fieldset className="fin-settings-set">
      <legend>{t.icon}</legend>
      <div className="fin-settings-picks">
        {ICONS.map((icon) => (
          <button
            key={icon}
            type="button"
            className="fin-settings-pick"
            aria-label={t.iconChoice(t.icons[icon])}
            aria-pressed={value === icon}
            onClick={() => onChange(icon)}
          >
            <DynIcon name={icon} size={18} />
          </button>
        ))}
      </div>
    </fieldset>
  );
}

export function ColorPicker({ value, onChange }: PickerProps) {
  const t = useTexts(TEXTS);
  return (
    <fieldset className="fin-settings-set">
      <legend>{t.color}</legend>
      <div className="fin-settings-picks">
        {COLORS.map((color) => (
          <button
            key={color}
            type="button"
            className="fin-settings-pick fin-settings-swatch"
            style={{ "--cat": color } as CSSProperties}
            aria-label={t.colorChoice(t.colors[color])}
            aria-pressed={value === color}
            onClick={() => onChange(color)}
          >
            {value === color && <Check size={16} aria-hidden="true" />}
          </button>
        ))}
      </div>
    </fieldset>
  );
}
