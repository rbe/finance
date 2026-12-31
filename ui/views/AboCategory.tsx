import type { CSSProperties } from "react";
import type { Category } from "../../shared/kernel/types.ts";

/** The name of a category with a dot in its colour. */
export function AboCategory({ category }: { category: Category }) {
  return (
    <span className="fin-inline">
      <span className="fin-dot" style={{ "--cat": category.color } as CSSProperties} />
      {category.label}
    </span>
  );
}
