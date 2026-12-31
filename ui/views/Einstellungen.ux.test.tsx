// id: ADR-0001
// id: ADR-0004
// id: ADR-0019
import { fireEvent, screen, waitFor } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import type { Category } from "../../shared/kernel/types.ts";
import { fakeServer, renderView, type SentRequest } from "../testing/renderView.tsx";
import { Einstellungen } from "./Einstellungen.tsx";

const cat = (id: string, label: string): Category => ({
  id,
  label,
  icon: "Home",
  color: "#60a5fa",
  budgetCents: 50_000,
});

/** Keeps what the page writes, as the server does. */
function serve() {
  const docs: Record<string, string> = {
    fdv2_cats: JSON.stringify([cat("wohnen", "Wohnen"), cat("freizeit", "Freizeit")]),
    fdv2_cat_rules: JSON.stringify([
      { cat: "wohnen", kw: ["miete", "strom"] },
      { cat: "freizeit", kw: [] },
    ]),
  };
  const document = (key: string) => ({
    [`GET /api/kv/${key}`]: () => ({ value: docs[key] }),
    [`PUT /api/kv/${key}`]: ({ body }: SentRequest) => {
      docs[key] = (body as { value: string }).value;
      return {};
    },
  });
  return fakeServer({
    ...document("fdv2_cats"),
    ...document("fdv2_cat_rules"),
    "GET /api/stats/dashboard": () => ({ budgetStatus: [], totalBudgetCents: 0 }),
    "POST /api/recategorize": () => ({ updated: 0, months: 0, kept: 0 }),
  });
}

const writes = (sent: SentRequest[]) => sent.filter((r) => r.method === "PUT");
const button = (name: string) => screen.getByRole("button", { name });
const edit = async (name: string) =>
  fireEvent.click(await screen.findByRole("button", { name: `${name} bearbeiten` }));

it("marks an empty name and an invalid budget and saves nothing", async () => {
  const sent = serve();
  renderView(<Einstellungen />);
  await edit("Wohnen");
  const name = screen.getByLabelText("Name");
  const budget = screen.getByLabelText("Budget/Monat (€)");
  fireEvent.change(budget, { target: { value: "" } });
  fireEvent.change(name, { target: { value: " " } });

  fireEvent.click(button("Speichern"));

  expect(name).toHaveFocus();
  expect(name).toHaveAccessibleDescription("Gib einen Namen ein.");
  expect(budget).toHaveAttribute("aria-invalid", "true");
  expect(writes(sent)).toEqual([]);
  fireEvent.change(name, { target: { value: "Wohnen" } });
  fireEvent.click(button("Speichern"));
  expect(budget).toHaveFocus();
  expect(writes(sent)).toEqual([]);
});

it("saves a neutral category although the hidden budget field was cleared", async () => {
  const sent = serve();
  renderView(<Einstellungen />);
  await edit("Wohnen");
  fireEvent.change(screen.getByLabelText("Budget/Monat (€)"), { target: { value: "" } });
  fireEvent.click(screen.getByRole("checkbox"));

  fireEvent.click(button("Speichern"));

  await waitFor(() => expect(writes(sent)).toHaveLength(1));
});

it("keeps the inline budget editor open with an error, and Escape returns the focus", async () => {
  const sent = serve();
  renderView(<Einstellungen />);
  fireEvent.click(await screen.findByRole("button", { name: /Budget für Wohnen bearbeiten/ }));
  const field = screen.getByLabelText("Budget für Wohnen (€/Monat)");
  fireEvent.change(field, { target: { value: "abc" } });

  fireEvent.keyDown(field, { key: "Enter" });

  expect(field).toHaveAttribute("aria-invalid", "true");
  expect(screen.getByRole("alert")).toHaveTextContent("Gib einen Betrag ab 0 ein");
  expect(writes(sent)).toEqual([]);
  fireEvent.keyDown(field, { key: "Escape" });
  expect(screen.getByRole("button", { name: /Budget für Wohnen bearbeiten/ })).toHaveFocus();
});

it("returns the focus to the budget button after Enter", async () => {
  serve();
  renderView(<Einstellungen />);
  fireEvent.click(await screen.findByRole("button", { name: /Budget für Wohnen bearbeiten/ }));

  fireEvent.keyDown(screen.getByLabelText("Budget für Wohnen (€/Monat)"), { key: "Enter" });

  expect(screen.getByRole("button", { name: /Budget für Wohnen bearbeiten/ })).toHaveFocus();
});

it("focuses the editor when it opens and the opening button when it closes", async () => {
  serve();
  renderView(<Einstellungen />);

  await edit("Freizeit");
  expect(screen.getByLabelText("Name")).toHaveFocus();
  fireEvent.click(button("Abbrechen"));
  expect(button("Freizeit bearbeiten")).toHaveFocus();

  fireEvent.click(button("+ Neue Kategorie"));
  fireEvent.click(button("Zurück"));
  expect(button("+ Neue Kategorie")).toHaveFocus();
});

it("moves the focus to the next category after a delete, else to the heading", async () => {
  serve();
  vi.spyOn(window, "confirm").mockReturnValue(true);
  renderView(<Einstellungen />);

  await edit("Wohnen");
  fireEvent.click(button("Wohnen löschen"));
  expect(button("Freizeit bearbeiten")).toHaveFocus();

  await waitFor(() =>
    expect(screen.queryByRole("button", { name: "Wohnen bearbeiten" })).not.toBeInTheDocument(),
  );
  await edit("Freizeit");
  fireEvent.click(button("Freizeit löschen"));
  expect(screen.getByText("Einstellungen")).toHaveFocus();
});

it("moves the focus to the next keyword after one is removed, else to the field", async () => {
  serve();
  renderView(<Einstellungen />);
  fireEvent.click(await screen.findByRole("button", { name: "Keywords von Wohnen (2)" }));

  fireEvent.click(button("Keyword miete entfernen"));
  await waitFor(() => expect(button("Keyword strom entfernen")).toHaveFocus());

  fireEvent.click(button("Keyword strom entfernen"));
  await waitFor(() => expect(screen.getByLabelText("Neues Keyword für Wohnen")).toHaveFocus());
});
