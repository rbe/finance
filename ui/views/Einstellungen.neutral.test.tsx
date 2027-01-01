// id: ADR-0019 ADR-2027-01-01-n4s
import { fireEvent, screen, waitFor } from "@testing-library/react";
import { expect, it } from "vitest";
import type { Category } from "../../shared/kernel/types.ts";
import { fakeServer, renderView, stored, type SentRequest } from "../testing/renderView.tsx";
import { Einstellungen } from "./Einstellungen.tsx";

// The owner marks a neutral category here, and the flag round-trips through
// `fdv2_cats`.

const CATS: Category[] = [
  {
    id: "transfer",
    label: "Umbuchung",
    icon: "Package",
    budgetCents: 0,
    color: "#22c55e",
    neutral: true,
  },
  { id: "food", label: "Lebensmittel", icon: "Package", budgetCents: 40_000, color: "#22c55e" },
  { id: "other", label: "Sonstiges", icon: "Package", budgetCents: 0, color: "#22c55e" },
];

const NEUTRAL = "Zählt nicht als Einnahme oder Ausgabe";

function serve() {
  return fakeServer({
    "GET /api/kv/fdv2_cats": () => stored(CATS),
    "PUT /api/kv/fdv2_cats": () => ({ ok: true }),
    "GET /api/kv/fdv2_cat_rules": () => stored(CATS.map((c) => ({ cat: c.id, kw: [] }))),
    "GET /api/stats/dashboard": () => ({ budgetStatus: [], totalBudgetCents: 40_000 }),
  });
}

async function savedCats(sent: SentRequest[]): Promise<Category[]> {
  const put = () => sent.find((r) => r.method === "PUT" && r.url === "/api/kv/fdv2_cats");
  await waitFor(() => expect(put()).toBeDefined());
  return JSON.parse((put()!.body as { value: string }).value) as Category[];
}

const edit = async (name: string) =>
  fireEvent.click(await screen.findByRole("button", { name: `${name} bearbeiten` }));

const done = () => fireEvent.click(screen.getByRole("button", { name: "Fertig" }));

it("stores neutral when the box is ticked, and hides the budget", async () => {
  const sent = serve();
  renderView(<Einstellungen />);
  await edit("Lebensmittel");

  expect(screen.getByLabelText("Budget/Monat (€)")).toBeInTheDocument();
  fireEvent.click(screen.getByLabelText(NEUTRAL));
  expect(screen.queryByLabelText("Budget/Monat (€)")).not.toBeInTheDocument();
  done();

  expect((await savedCats(sent)).find((c) => c.id === "food")!.neutral).toBe(true);
});

it("keeps the flag when a neutral category is edited", async () => {
  const sent = serve();
  renderView(<Einstellungen />);
  await edit("Umbuchung");

  expect(screen.getByLabelText(NEUTRAL)).toBeChecked();
  fireEvent.change(screen.getByLabelText("Name"), { target: { value: "Eigene Konten" } });
  done();

  expect((await savedCats(sent)).find((c) => c.id === "transfer")).toMatchObject({
    label: "Eigene Konten",
    neutral: true,
  });
});

it("drops the flag from the list when the box is unticked", async () => {
  const sent = serve();
  renderView(<Einstellungen />);
  await edit("Umbuchung");

  fireEvent.click(screen.getByLabelText(NEUTRAL));
  done();

  expect("neutral" in (await savedCats(sent)).find((c) => c.id === "transfer")!).toBe(false);
});

it("offers no switch for the fallback category", async () => {
  serve();
  renderView(<Einstellungen />);
  await edit("Sonstiges");

  expect(screen.queryByLabelText(NEUTRAL)).not.toBeInTheDocument();
});

it("shows a neutral category without a budget in the list", async () => {
  serve();
  renderView(<Einstellungen />);
  await screen.findByText("Umbuchung");

  expect(
    screen.queryByRole("button", { name: /Budget für Umbuchung bearbeiten/ }),
  ).not.toBeInTheDocument();
  expect(
    screen.getByRole("button", { name: /Budget für Lebensmittel bearbeiten/ }),
  ).toBeInTheDocument();
});
