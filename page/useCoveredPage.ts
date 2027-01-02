import { useEffect, useLayoutEffect, useRef } from "react";

/** `inert` does not stop the keyboard listeners of Finanzen on `document`. */
function keepKeysFromPage(event: KeyboardEvent): void {
  event.stopPropagation();
}

/**
 * While the sign-in page covers an open Finanzen, it has the focus, and no
 * shortcut or Escape reaches Finanzen behind it. Then the focus goes back.
 */
export function useCoveredPage(covered: boolean) {
  const page = useRef<HTMLElement>(null);
  const before = useRef<Element | null>(null);

  useLayoutEffect(() => {
    if (covered) {
      before.current = document.activeElement;
      page.current?.focus();
    } else if (before.current instanceof HTMLElement) {
      before.current.focus();
      before.current = null;
    }
  }, [covered]);

  useEffect(() => {
    if (!covered) return;
    window.addEventListener("keydown", keepKeysFromPage, true);
    return () => window.removeEventListener("keydown", keepKeysFromPage, true);
  }, [covered]);

  return page;
}
