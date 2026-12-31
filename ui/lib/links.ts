import { useState } from "react";

// The shell matches the path of a page exactly, so a page takes its subject
// from the query. A link is relative: it stays below the place where the shell
// mounted the pages (rule 9 of rbe/orgme-contract).

export const links = {
  bookings: "buch",
  import: "import",
  settings: "settings",
  depot: "depot",
  security: (isin: string) => `wertpapier?isin=${encodeURIComponent(isin)}`,
  category: (id: string) => `kat?id=${encodeURIComponent(id)}`,
};

/** Opens another page of the subsystem, after an action and not from a link. */
export function openPage(link: string): void {
  window.location.assign(link);
}

function writeParameter(name: string, value: string): void {
  const url = new URL(window.location.href);
  url.searchParams.set(name, value);
  window.history.replaceState(window.history.state, "", url);
}

/** A parameter of the address that the page can change, such as the year. */
export function useAddressParameter(name: string): [string | null, (value: string) => void] {
  const [value, setValue] = useState(() => new URLSearchParams(window.location.search).get(name));
  function change(next: string) {
    writeParameter(name, next);
    setValue(next);
  }
  return [value, change];
}
