import { Tag } from "lucide-react";
import type { CSSProperties } from "react";
import type { Category } from "../../shared/kernel/types.ts";
import { DynIcon } from "../lib/icons.tsx";

interface CategoryIconProps {
  cat: string;
  cats: Category[];
  size?: number;
}

/** The icon of a category in the colour that the owner chose for it. The name stands beside it. */
export function CategoryIcon({ cat, cats, size = 32 }: CategoryIconProps) {
  const found = cat === "other" ? undefined : cats.find(({ id }) => id === cat);
  const style = { width: size, height: size, "--cat": found?.color ?? "var(--warn)" };
  const iconSize = Math.round(size / 2);
  return (
    <span className="fin-cat" style={style as CSSProperties} aria-hidden="true">
      {found ? <DynIcon name={found.icon} size={iconSize} /> : <Tag size={iconSize} />}
    </span>
  );
}
