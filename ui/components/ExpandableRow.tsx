import { ChevronDown, ChevronRight } from "lucide-react";
import { useId, type ReactNode } from "react";

interface ExpandableRowProps {
  expanded: boolean;
  onToggle: () => void;
  /** Says what the row opens. The content of the row alone rarely says it. */
  label: string;
  /** Before the opening button, such as an icon that is a button of its own. */
  lead?: ReactNode;
  /** The content of the opening button: text, no control. */
  children: ReactNode;
  /** After the opening button: the other buttons of the row. */
  actions?: ReactNode;
  /** Below the row, while it is open. */
  detail: ReactNode;
}

/**
 * A row of a list that opens its details below it. The opening button and the
 * other controls stand side by side, because a button holds no other control.
 */
export function ExpandableRow({
  expanded,
  onToggle,
  label,
  lead,
  children,
  actions,
  detail,
}: ExpandableRowProps) {
  const detailId = useId();
  const Chevron = expanded ? ChevronDown : ChevronRight;
  return (
    <li className="fin-row">
      <div className="fin-row-line">
        {lead}
        <button
          type="button"
          className="fin-row-open"
          aria-expanded={expanded}
          aria-controls={expanded ? detailId : undefined}
          aria-label={label}
          onClick={onToggle}
        >
          {children}
          <Chevron size={14} aria-hidden="true" />
        </button>
        {actions}
      </div>
      {expanded && (
        <div id={detailId} className="fin-row-detail">
          {detail}
        </div>
      )}
    </li>
  );
}
