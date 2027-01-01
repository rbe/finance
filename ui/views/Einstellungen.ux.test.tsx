// id: ADR-0001 ADR-0004 ADR-0019 ADR-2027-01-01-n4s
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

it("marks an empty name and an invalid budget and creates nothing", async () => {
  const sent = serve();
  renderView(<Einstellungen />);
  fireEvent.click(await screen.findByRole("button", { name: "+ Neue Kategorie" }));
  const name = screen.getByLabelText("Name");
  const budget = screen.getByLabelText("Budget/Monat (€)");
  fireEvent.change(budget, { target: { value: "x" } });
  fireEvent.change(name, { target: { value: " " } });

  fireEvent.click(button("Anlegen"));

  expect(name).toHaveFocus();
  expect(name).toHaveAccessibleDescription("Gib einen Namen ein.");
  expect(budget).toHaveAttribute("aria-invalid", "true");
  expect(writes(sent)).toEqual([]);
  fireEvent.change(name, { target: { value: "Wohnen" } });
  fireEvent.click(button("Anlegen"));
  expect(budget).toHaveFocus();
  expect(writes(sent)).toEqual([]);
});

it("stores a neutral category although the hidden budget field was cleared", async () => {
  const sent = serve();
  renderView(<Einstellungen />);
  await edit("Wohnen");
  fireEvent.change(screen.getByLabelText("Budget/Monat (€)"), { target: { value: "" } });
  fireEvent.click(screen.getByRole("checkbox"));

  fireEvent.click(button("Fertig"));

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
  fireEvent.click(button("Fertig"));
  await waitFor(() => expect(button("Freizeit bearbeiten")).toHaveFocus());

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
  await waitFor(() => expect(button("Freizeit bearbeiten")).toHaveFocus());

  await waitFor(() =>
    expect(screen.queryByRole("button", { name: "Wohnen bearbeiten" })).not.toBeInTheDocument(),
  );
  await edit("Freizeit");
  fireEvent.click(button("Freizeit löschen"));
  await waitFor(() => expect(screen.getByText("Einstellungen")).toHaveFocus());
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

const nameField = () => screen.getByLabelText("Name");
const typeName = (value: string) => fireEvent.change(nameField(), { target: { value } });

it("stores a change of a category without a button", async () => {
  const sent = serve();
  renderView(<Einstellungen />);
  await edit("Wohnen");

  typeName("Miete");
  fireEvent.blur(nameField());

  expect(await screen.findByText("Gespeichert.")).toBeInTheDocument();
  expect(writes(sent)).toHaveLength(1);
  expect(nameField()).toHaveValue("Miete");
  expect(screen.queryByRole("button", { name: "Speichern" })).not.toBeInTheDocument();
});

it("names the empty field, and stays until the change is given up", async () => {
  const sent = serve();
  renderView(<Einstellungen />);
  await edit("Wohnen");

  typeName("");
  fireEvent.click(button("Zurück"));

  expect(
    screen.getByText("Noch nicht gespeichert. Name: Gib einen Namen ein."),
  ).toBeInTheDocument();
  expect(writes(sent)).toEqual([]);
  fireEvent.click(await screen.findByRole("button", { name: "Ohne Speichern schließen" }));
  expect(button("Wohnen bearbeiten")).toBeInTheDocument();
});

it("keeps the text after a failed write, shows the failure once, and closes without it", async () => {
  fakeServer({
    "GET /api/kv/fdv2_cats": () => ({ value: JSON.stringify([cat("wohnen", "Wohnen")]) }),
    "GET /api/kv/fdv2_cat_rules": () => ({ value: '[{"cat":"wohnen","kw":[]}]' }),
    "PUT /api/kv/fdv2_cats": () => Response.json({ error: "Platte voll" }, { status: 500 }),
    "GET /api/stats/dashboard": () => ({ budgetStatus: [], totalBudgetCents: 0 }),
  });
  renderView(<Einstellungen />);
  await edit("Wohnen");

  typeName("Miete");
  fireEvent.blur(nameField());

  expect(await screen.findByRole("alert")).toHaveTextContent(
    "Speichern fehlgeschlagen: Platte voll",
  );
  expect(screen.getAllByRole("alert")).toHaveLength(1);
  expect(nameField()).toHaveValue("Miete");
  fireEvent.click(screen.getByRole("button", { name: "Ohne Speichern schließen" }));
  expect(button("Wohnen bearbeiten")).toBeInTheDocument();
});

it("creates a new category with one button", async () => {
  const sent = serve();
  renderView(<Einstellungen />);
  fireEvent.click(await screen.findByRole("button", { name: "+ Neue Kategorie" }));

  typeName("Fitness");
  fireEvent.blur(nameField());
  expect(writes(sent)).toEqual([]);
  fireEvent.click(button("Anlegen"));

  expect(await screen.findByRole("button", { name: "Fitness bearbeiten" })).toBeInTheDocument();
});
