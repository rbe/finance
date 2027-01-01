// id: ADR-0003 ADR-2027-01-01-n4s
import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import type { Category } from "../../shared/kernel/types.ts";
import type { CatRule } from "../../shared/ledger/categorize.ts";
import { fakeServer, renderView, stored, type SentRequest } from "../testing/renderView.tsx";
import { Einstellungen } from "./Einstellungen.tsx";

// Data-loss guards of the category editor. The document `fdv2_cat_rules` is the
// priority list of the keywords and starts a new sorting of every booking, so a
// write from a bad index or from the empty placeholder has no undo.

const CATS: Category[] = ["a", "b", "c", "d"].map((id, i) => ({
  id,
  label: `Kategorie ${id.toUpperCase()}`,
  icon: "Package",
  budgetCents: 10000 * (i + 1),
  color: "#22c55e",
}));

const WITH_OTHER: Category[] = [
  ...CATS,
  { id: "other", label: "Sonstiges", icon: "Package", budgetCents: 0, color: "#888888" },
];

const RULES: CatRule[] = CATS.map((c) => ({ cat: c.id, kw: [c.id] }));

interface ServerOptions {
  cats?: Category[];
  /** `"fail"`: the read returns 500. `"hang"`: it never answers. */
  rules?: CatRule[] | "fail" | "hang";
  rulesWriteFails?: boolean;
}

function serve({ cats = CATS, rules = RULES, rulesWriteFails = false }: ServerOptions = {}) {
  return fakeServer({
    "GET /api/kv/fdv2_cats": () => stored(cats),
    "PUT /api/kv/fdv2_cats": () => ({ ok: true }),
    "GET /api/kv/fdv2_cat_rules": () => {
      if (rules === "hang") return new Promise(() => {});
      if (rules === "fail") return Response.json({ error: "KV kaputt" }, { status: 500 });
      return stored(rules);
    },
    "PUT /api/kv/fdv2_cat_rules": () =>
      rulesWriteFails
        ? Response.json({ error: "Schreiben fehlgeschlagen" }, { status: 500 })
        : { ok: true },
    "GET /api/stats/dashboard": () => ({ budgetStatus: [], totalBudgetCents: 0 }),
    "POST /api/recategorize": () => ({ updated: 2, months: 1, kept: 1 }),
  });
}

const writes = (sent: SentRequest[], key: string) =>
  sent
    .filter((r) => r.method === "PUT" && r.url === `/api/kv/${key}`)
    .map((r) => JSON.parse((r.body as { value: string }).value) as unknown);

const rulePuts = (sent: SentRequest[]) => writes(sent, "fdv2_cat_rules") as CatRule[][];

const wait = (ms = 50) =>
  act(async () => {
    await new Promise((r) => setTimeout(r, ms));
  });

const click = async (name: string | RegExp) =>
  fireEvent.click(await screen.findByRole("button", { name }));

const reorderButtons = () => screen.queryAllByRole("button", { name: /nach (oben|unten)$/ });

it("does not rewrite the rules for 'nach oben' on the first row", async () => {
  const sent = serve();
  renderView(<Einstellungen />);

  const up = await screen.findByRole("button", { name: "Kategorie A nach oben" });
  expect(up).toBeDisabled();
  fireEvent.click(up);
  await wait();
  expect(rulePuts(sent)).toHaveLength(0);
});

it("does not rewrite the rules for 'nach unten' on the last row", async () => {
  const sent = serve();
  renderView(<Einstellungen />);

  const down = await screen.findByRole("button", { name: "Kategorie D nach unten" });
  expect(down).toBeDisabled();
  fireEvent.click(down);
  await wait();
  expect(rulePuts(sent)).toHaveLength(0);
});

it("reorders a middle row, orders the categories alike, and sorts the bookings", async () => {
  const sent = serve();
  renderView(<Einstellungen />);

  await click("Kategorie B nach oben");

  expect(await screen.findByText(/2 Transaktionen in 1 Monat neu/)).toHaveTextContent("1 von Hand");
  expect(rulePuts(sent)).toHaveLength(1);
  expect(rulePuts(sent)[0].map((r) => r.cat)).toEqual(["b", "a", "c", "d"]);
  const cats = writes(sent, "fdv2_cats").at(-1) as Category[];
  expect(cats.map((c) => c.id)).toEqual(["b", "a", "c", "d"]);
});

it("offers no reorder control while the rules are not loaded yet", async () => {
  const sent = serve({ rules: "hang" });
  renderView(<Einstellungen />);
  await screen.findByText("Kategorie A");

  expect(reorderButtons()).toHaveLength(0);
  expect(rulePuts(sent)).toHaveLength(0);
});

it("refuses to delete a category while the rules failed to load, and says so", async () => {
  const sent = serve({ rules: "fail" });
  const confirm = vi.spyOn(window, "confirm").mockReturnValue(true);
  renderView(<Einstellungen />);
  await screen.findByRole("alert");

  await click("Kategorie A bearbeiten");
  await click("Kategorie A löschen");
  await wait();

  expect(rulePuts(sent)).toHaveLength(0);
  expect(writes(sent, "fdv2_cats")).toHaveLength(0);
  expect(screen.getByRole("alert")).toHaveTextContent(
    "Keyword-Regeln konnten nicht geladen werden",
  );
  confirm.mockRestore();
});

it("writes no rule for a new category while the rules failed to load", async () => {
  const sent = serve({ rules: "fail" });
  renderView(<Einstellungen />);
  await screen.findByRole("alert");

  await click("+ Neue Kategorie");
  fireEvent.change(screen.getByLabelText("Name"), { target: { value: "Fitness" } });
  await click("Anlegen");
  await wait();

  expect(rulePuts(sent)).toHaveLength(0);
  expect(writes(sent, "fdv2_cats")).toHaveLength(1);
});

it("loads the rules again on request", async () => {
  const sent = serve({ rules: "fail" });
  renderView(<Einstellungen />);
  const reads = () => sent.filter((r) => r.url === "/api/kv/fdv2_cat_rules").length;

  await click("Regeln erneut laden");

  await waitFor(() => expect(reads()).toBe(2));
});

it("tries to complete the rules once, even when the write keeps failing", async () => {
  const sent = serve({ rules: [], rulesWriteFails: true });
  renderView(<Einstellungen />);

  expect(await screen.findByRole("alert")).toHaveTextContent(
    "Regeln konnten nicht ergänzt werden: Schreiben fehlgeschlagen",
  );
  // Time for the rollback, the read, and the render to start it again.
  await wait(250);
  expect(rulePuts(sent)).toHaveLength(1);
});

it("completes the missing rules once when the write succeeds", async () => {
  const sent = serve({ rules: [{ cat: "a", kw: ["rewe"] }] });
  renderView(<Einstellungen />);

  await waitFor(() => expect(rulePuts(sent)).toHaveLength(1));
  expect(rulePuts(sent)[0].map((r) => r.cat)).toEqual(["a", "b", "c", "d"]);
  await wait(250);
  expect(rulePuts(sent)).toHaveLength(1);
});

it("adds, removes, and moves keywords", async () => {
  const sent = serve();
  renderView(<Einstellungen />);
  await click("Keywords von Kategorie A (1)");

  const input = screen.getByLabelText("Neues Keyword für Kategorie A");
  fireEvent.change(input, { target: { value: " REWE " } });
  fireEvent.keyDown(input, { key: "Enter" });
  await waitFor(() => expect(rulePuts(sent)).toHaveLength(1));
  expect(rulePuts(sent)[0][0].kw).toEqual(["a", "rewe"]);

  await click("Keyword a entfernen");
  await waitFor(() => expect(rulePuts(sent)).toHaveLength(2));
  expect(rulePuts(sent)[1][0].kw).not.toContain("a");
});

it("moves a dragged keyword to another open category", async () => {
  const sent = serve();
  renderView(<Einstellungen />);
  await click("Keywords von Kategorie A (1)");
  await click("Keywords von Kategorie B (1)");

  const dataTransfer = { effectAllowed: "" };
  fireEvent.dragStart(screen.getByText("a", { selector: "span" }), { dataTransfer });
  fireEvent.drop(screen.getByLabelText("Neues Keyword für Kategorie B"), { dataTransfer });

  await waitFor(() => expect(rulePuts(sent)).toHaveLength(1));
  expect(rulePuts(sent)[0].slice(0, 2)).toEqual([
    { cat: "a", kw: [] },
    { cat: "b", kw: ["b", "a"] },
  ]);
});

it("saves a budget that is typed in the list, and drops it on Escape", async () => {
  const sent = serve();
  renderView(<Einstellungen />);

  await click(/Budget für Kategorie A bearbeiten/);
  const first = screen.getByLabelText("Budget für Kategorie A (€/Monat)");
  fireEvent.change(first, { target: { value: "99" } });
  fireEvent.keyDown(first, { key: "Escape" });
  expect(writes(sent, "fdv2_cats")).toHaveLength(0);

  await click(/Budget für Kategorie A bearbeiten/);
  const field = screen.getByLabelText("Budget für Kategorie A (€/Monat)");
  fireEvent.change(field, { target: { value: "123,45" } });
  fireEvent.keyDown(field, { key: "Enter" });
  await waitFor(() => expect(writes(sent, "fdv2_cats")).toHaveLength(1));
  expect((writes(sent, "fdv2_cats")[0] as Category[])[0].budgetCents).toBe(12_345);
});

it("offers no delete button for 'Sonstiges'", async () => {
  serve({ cats: WITH_OTHER });
  renderView(<Einstellungen />);

  await click("Sonstiges bearbeiten");

  await screen.findByRole("button", { name: "Fertig" });
  expect(screen.queryByRole("button", { name: /löschen/i })).not.toBeInTheDocument();
});

it("deletes another category and its rule after the confirmation", async () => {
  const sent = serve({ cats: WITH_OTHER, rules: [...RULES, { cat: "other", kw: [] }] });
  const confirm = vi.spyOn(window, "confirm").mockReturnValueOnce(false).mockReturnValue(true);
  renderView(<Einstellungen />);
  await click("Kategorie A bearbeiten");

  await click("Kategorie A löschen");
  await wait();
  expect(writes(sent, "fdv2_cats")).toHaveLength(0);
  await click("Kategorie A löschen");

  await waitFor(() => expect(rulePuts(sent)).toHaveLength(1));
  expect(rulePuts(sent)[0].map((r) => r.cat)).toEqual(["b", "c", "d", "other"]);
  expect((writes(sent, "fdv2_cats")[0] as Category[]).map((c) => c.id)).not.toContain("a");
  confirm.mockRestore();
});
