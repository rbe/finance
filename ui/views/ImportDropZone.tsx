import { Building2 } from "lucide-react";
import { useId, useRef, useState, type DragEvent, type MouseEvent } from "react";
import { useTexts } from "../language.ts";
import { TEXTS } from "./Import.texts.ts";

/** Takes files by dropping them or from the file dialog, which the keyboard opens too. */
export function ImportDropZone({ onFiles }: { onFiles: (files: FileList) => void }) {
  const t = useTexts(TEXTS);
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);

  const onDragOver = (event: DragEvent) => {
    event.preventDefault();
    setOver(true);
  };
  const onDrop = (event: DragEvent) => {
    event.preventDefault();
    setOver(false);
    onFiles(event.dataTransfer.files);
  };
  const onClick = (event: MouseEvent) => {
    // The label and the input open the dialog themselves.
    if ((event.target as HTMLElement).closest("label, input")) return;
    input.current?.click();
  };

  return (
    <div
      className={over ? "fin-import-drop fin-import-drop--over" : "fin-import-drop"}
      onDragOver={onDragOver}
      onDragLeave={() => setOver(false)}
      onDrop={onDrop}
      onClick={onClick}
    >
      <Building2 size={38} strokeWidth={1.5} aria-hidden="true" />
      <h2 className="fin-import-drop-title">{t.drop}</h2>
      <p className="fin-hint">{t.dropHint}</p>
      <input
        ref={input}
        id={id}
        className="fin-import-file"
        type="file"
        accept=".xml,.csv"
        multiple
        onChange={(event) => event.target.files && onFiles(event.target.files)}
      />
      <label htmlFor={id} className="ui-btn ui-btn--secondary">
        {t.choose}
      </label>
    </div>
  );
}
