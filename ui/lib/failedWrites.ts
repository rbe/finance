// The failed writes that no page shows itself. The query client reports each
// one here, so a page that forgets a failure still shows it.

let failures: readonly unknown[] = [];
const listeners = new Set<() => void>();

function replace(next: readonly unknown[]): void {
  failures = next;
  for (const listener of [...listeners]) listener();
}

export const failedWrites = {
  read: () => failures,
  subscribe(listener: () => void): () => void {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
  report: (error: unknown) => replace([...failures, error]),
  clear: () => replace([]),
};
