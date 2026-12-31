import { DescriptionList } from "@rbe/orgme-ui";
import type { ReactNode } from "react";

/** A signed figure has its sign in the text, so the colour only repeats it. */
export function signClass(figure: number | null): string {
  if (figure !== null && figure > 0) return "num fin-ok";
  if (figure !== null && figure < 0) return "num fin-bad";
  return "num";
}

/** Label and figure pairs of a security or of the whole depot. */
export function DepotFacts({ items }: { items: Array<[ReactNode, ReactNode]> }) {
  return (
    <div className="fin-depot-facts">
      <DescriptionList items={items} />
    </div>
  );
}
