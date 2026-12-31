import { X } from "lucide-react";
import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { useTexts } from "../language.ts";
import { TEXTS } from "./Einstellungen.texts.ts";

function AddKeyword({ name, onAdd }: { name: string; onAdd: (keyword: string) => void }) {
  const t = useTexts(TEXTS);
  const [text, setText] = useState("");
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key !== "Enter" || !text.trim()) return;
    event.preventDefault();
    onAdd(text.trim().toLowerCase());
    setText("");
  };
  return (
    <input
      className="fin-settings-add"
      value={text}
      aria-label={t.addKeyword(name)}
      placeholder={t.addKeywordExample}
      onChange={(event) => setText(event.target.value)}
      onKeyDown={onKeyDown}
    />
  );
}

/** Dragging a keyword to the list of another category. */
export interface KeywordDrag {
  start: (index: number) => void;
  end: () => void;
}

interface CategoryKeywordsProps {
  name: string;
  keywords: string[];
  onAdd: (keyword: string) => void;
  onRemove: (index: number) => void;
  drag?: KeywordDrag;
}

/**
 * Moves the focus after a keyword is gone: to the next one, else to the field
 * for a new one.
 */
function useFocusAfterRemoval(count: number) {
  const list = useRef<HTMLDivElement>(null);
  const removed = useRef<number | null>(null);
  useEffect(() => {
    const index = removed.current;
    if (index === null) return;
    removed.current = null;
    const next = list.current?.querySelectorAll("button")[index];
    (next ?? list.current?.querySelector("input"))?.focus();
  }, [count]);
  const note = (index: number) => {
    removed.current = index;
  };
  return { list, note };
}

export function CategoryKeywords({ name, keywords, onAdd, onRemove, drag }: CategoryKeywordsProps) {
  const t = useTexts(TEXTS);
  const { list, note } = useFocusAfterRemoval(keywords.length);
  const remove = (index: number) => {
    note(index);
    onRemove(index);
  };
  return (
    <div ref={list} className="fin-settings-keywords">
      {keywords.map((keyword, index) => (
        <span
          key={keyword + index}
          className="fin-settings-keyword"
          draggable={drag !== undefined}
          onDragStart={(event) => {
            event.dataTransfer.effectAllowed = "move";
            drag?.start(index);
          }}
          onDragEnd={drag?.end}
        >
          {keyword}
          <button
            type="button"
            title={t.remove}
            aria-label={t.removeKeyword(keyword)}
            onClick={() => remove(index)}
          >
            <X size={12} aria-hidden="true" />
          </button>
        </span>
      ))}
      <AddKeyword name={name} onAdd={onAdd} />
    </div>
  );
}
