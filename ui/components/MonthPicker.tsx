import { ChevronDown, ChevronLeft, ChevronRight } from "lucide-react";
import {
  useEffect,
  useId,
  useRef,
  useState,
  type FocusEvent,
  type KeyboardEvent,
  type RefObject,
} from "react";
import { searchMonths, yearsOfMonths } from "../../shared/kernel/monthSearch.ts";
import type { MonthKey } from "../../shared/kernel/types.ts";
import { useTexts } from "../language.ts";
import { useMonthNames } from "../lib/monthNames.ts";
import { TEXTS } from "./MonthPicker.texts.ts";

interface MonthPickerProps {
  /** The months with bookings, newest first, as the server names them. */
  months: readonly MonthKey[];
  /** The selected month, or "" when none is selected yet. */
  value: MonthKey;
  onChange: (month: MonthKey) => void;
}

/** Closes the panel when the owner presses outside of the picker. */
function useCloseOutside(open: boolean, root: RefObject<HTMLElement | null>, close: () => void) {
  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: PointerEvent) => {
      if (!root.current?.contains(e.target as Node)) close();
    };
    document.addEventListener("pointerdown", onPointerDown);
    return () => document.removeEventListener("pointerdown", onPointerDown);
  });
}

/**
 * Selects one month with bookings. The arrows go to the next older or newer
 * month. The panel reaches every month: it narrows the list by a typed text or
 * by a year, and shows each year as a grid.
 */
export function MonthPicker({ months, value, onChange }: MonthPickerProps) {
  const t = useTexts(TEXTS);
  const { long } = useMonthNames();
  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const panelId = useId();
  useCloseOutside(open, rootRef, () => setOpen(false));

  if (months.length === 0) return <p role="status">{t.noMonths}</p>;

  const index = months.indexOf(value);
  const older = index >= 0 ? months[index + 1] : undefined;
  const newer = index > 0 ? months[index - 1] : undefined;
  const closeWithFocus = () => {
    setOpen(false);
    triggerRef.current?.focus();
  };
  const choose = (month: MonthKey) => {
    onChange(month);
    closeWithFocus();
  };
  const step = (month: MonthKey) => {
    onChange(month);
    // The arrow is disabled at the last month and would lose the focus.
    if (month === months[0] || month === months.at(-1)) triggerRef.current?.focus();
  };
  // A press that focuses nothing has no next target; useCloseOutside covers it.
  const onBlur = (e: FocusEvent) => {
    if (e.relatedTarget && !e.currentTarget.contains(e.relatedTarget)) setOpen(false);
  };

  return (
    <div className="fin-months" ref={rootRef} onBlur={onBlur}>
      <button
        type="button"
        className="ui-btn ui-btn--secondary"
        aria-label={t.older}
        disabled={!older}
        onClick={() => older && step(older)}
      >
        <ChevronLeft size={16} aria-hidden="true" />
      </button>
      <button
        ref={triggerRef}
        type="button"
        className="ui-btn ui-btn--secondary"
        aria-label={t.month(value ? long(value) : t.none)}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={open ? panelId : undefined}
        onClick={() => setOpen(!open)}
      >
        {value ? long(value) : t.choose}
        <ChevronDown size={14} aria-hidden="true" />
      </button>
      <button
        type="button"
        className="ui-btn ui-btn--secondary"
        aria-label={t.newer}
        disabled={!newer}
        onClick={() => newer && step(newer)}
      >
        <ChevronRight size={16} aria-hidden="true" />
      </button>
      {open && (
        <MonthPanel
          id={panelId}
          months={months}
          value={value}
          onChoose={choose}
          onClose={closeWithFocus}
        />
      )}
    </div>
  );
}

interface MonthPanelProps {
  id: string;
  months: readonly MonthKey[];
  value: MonthKey;
  onChoose: (month: MonthKey) => void;
  onClose: () => void;
}

function sameMonthLastYear(month: MonthKey): MonthKey {
  return month ? `${Number(month.slice(0, 4)) - 1}${month.slice(4)}` : "";
}

function MonthPanel({ id, months, value, onChoose, onClose }: MonthPanelProps) {
  const t = useTexts(TEXTS);
  const [query, setQuery] = useState("");
  const matches = searchMonths(months, query);
  const years = yearsOfMonths(months);
  const lastYear = sameMonthLastYear(value);

  const onPanelKey = (e: KeyboardEvent) => {
    if (e.key !== "Escape") return;
    e.stopPropagation();
    onClose();
  };
  const onSearchKey = (e: KeyboardEvent) => {
    if (e.key !== "Enter" || matches.length === 0) return;
    e.preventDefault();
    onChoose(matches[0]);
  };

  return (
    <div
      id={id}
      className="ui-card fin-months-panel"
      role="dialog"
      aria-label={t.choose}
      onKeyDown={onPanelKey}
    >
      <input
        type="search"
        value={query}
        autoFocus
        aria-label={t.search}
        placeholder={t.example}
        onChange={(e) => setQuery(e.target.value)}
        onKeyDown={onSearchKey}
      />
      <div className="ui-chips" role="group" aria-label={t.quick}>
        <button type="button" className="ui-chip" onClick={() => onChoose(months[0])}>
          {t.newest}
        </button>
        {months.includes(lastYear) && (
          <button type="button" className="ui-chip" onClick={() => onChoose(lastYear)}>
            {t.lastYear}
          </button>
        )}
      </div>
      {years.length > 1 && (
        <div className="ui-chips" role="group" aria-label={t.year}>
          {years.map((year) => (
            <button
              key={year}
              type="button"
              className="ui-chip"
              aria-pressed={query.trim() === String(year)}
              onClick={() => setQuery(String(year))}
            >
              {year}
            </button>
          ))}
        </div>
      )}
      <div className="fin-months-list">
        {matches.length === 0 && <p role="status">{t.noMatch(query.trim())}</p>}
        {yearsOfMonths(matches).map((year) => (
          <YearGrid key={year} year={year} matches={matches} value={value} onChoose={onChoose} />
        ))}
      </div>
    </div>
  );
}

interface YearGridProps {
  year: number;
  matches: readonly MonthKey[];
  value: MonthKey;
  onChoose: (month: MonthKey) => void;
}

function YearGrid({ year, matches, value, onChoose }: YearGridProps) {
  const { names } = useMonthNames();
  return (
    <section aria-label={String(year)}>
      <h3 className="ui-section-title">{year}</h3>
      <div className="fin-months-grid">
        {names.map((name, i) => {
          const month = `${year}-${String(i + 1).padStart(2, "0")}`;
          return (
            <button
              key={month}
              type="button"
              className="ui-chip"
              disabled={!matches.includes(month)}
              aria-label={`${name} ${year}`}
              aria-pressed={month === value}
              onClick={() => onChoose(month)}
            >
              {name.slice(0, 3)}
            </button>
          );
        })}
      </div>
    </section>
  );
}
